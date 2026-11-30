import { writeFileSync } from 'node:fs';

// Fixtures for tests/AnalysisWidgets.spec.ts (prefix `ana-`).
//
// ana-cube.hdf5: a 16x16x5 IDIA-schema HDF5 cube (no Stokes axis) written by
// the minimal HDF5 writer below, so no HDF5 tooling is needed to regenerate it.
//   value(x, y, z) = 3 * spectrum[z] * (1 + y / 16)
//   spectrum = [1, 2, 4, 8, 16], except column x = 2: [-2, -1, 0, 1, 2]
//   pixel (1, 1) is NaN in every channel.
// WCS matches cube.fits (SIN, 0.001 deg pixels, FREQ axis at radio velocities
// 0..4 km/s for RESTFRQ = 1 GHz). The file carries the IDIA precomputed
// statistics: per channel (Statistics/XY) and for the whole cube
// (Statistics/XYZ), each with a 16-bin histogram between that min and max:
//   bin = min(floor((v - min) / ((max - min) / 16)), 15)
export const hdf5Cube = {
    width: 16,
    height: 16,
    depth: 5,
    bins: 16,
    value(x, y, z) {
        if (x === 1 && y === 1) return NaN;
        const spectrum = x === 2 ? [-2, -1, 0, 1, 2] : [1, 2, 4, 8, 16];
        return 3 * spectrum[z] * (1 + y / 16);
    },
};

// ---------------------------------------------------------------- HDF5 writer
// Superblock v2 and version 2 object headers with compact link storage, so no
// B-trees or heaps are needed. Every structure is fixed-size, which lets the
// writer lay out addresses in one pass before encoding.
const UNDEF = 0xffffffffffffffffn;

function lookup3(bytes) {
    // Bob Jenkins' lookup3 hashlittle (byte-wise variant), as H5checksum.c.
    let length = bytes.length;
    let a = (0xdeadbeef + length) | 0;
    let b = a;
    let c = a;
    const rot = (x, k) => (x << k) | (x >>> (32 - k));
    let k = 0;
    while (length > 12) {
        a =
            (a +
                (bytes[k] |
                    (bytes[k + 1] << 8) |
                    (bytes[k + 2] << 16) |
                    (bytes[k + 3] << 24))) |
            0;
        b =
            (b +
                (bytes[k + 4] |
                    (bytes[k + 5] << 8) |
                    (bytes[k + 6] << 16) |
                    (bytes[k + 7] << 24))) |
            0;
        c =
            (c +
                (bytes[k + 8] |
                    (bytes[k + 9] << 8) |
                    (bytes[k + 10] << 16) |
                    (bytes[k + 11] << 24))) |
            0;
        a = (a - c) | 0;
        a ^= rot(c, 4);
        c = (c + b) | 0;
        b = (b - a) | 0;
        b ^= rot(a, 6);
        a = (a + c) | 0;
        c = (c - b) | 0;
        c ^= rot(b, 8);
        b = (b + a) | 0;
        a = (a - c) | 0;
        a ^= rot(c, 16);
        c = (c + b) | 0;
        b = (b - a) | 0;
        b ^= rot(a, 19);
        a = (a + c) | 0;
        c = (c - b) | 0;
        c ^= rot(b, 4);
        b = (b + a) | 0;
        length -= 12;
        k += 12;
    }
    if (length === 0) return c >>> 0;
    const tail = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    for (let i = 0; i < length; i++) tail[i] = bytes[k + i];
    a =
        (a + (tail[0] | (tail[1] << 8) | (tail[2] << 16) | (tail[3] << 24))) |
        0;
    b =
        (b + (tail[4] | (tail[5] << 8) | (tail[6] << 16) | (tail[7] << 24))) |
        0;
    c =
        (c + (tail[8] | (tail[9] << 8) | (tail[10] << 16) | (tail[11] << 24))) |
        0;
    c ^= b;
    c = (c - rot(b, 14)) | 0;
    a ^= c;
    a = (a - rot(c, 11)) | 0;
    b ^= a;
    b = (b - rot(a, 25)) | 0;
    c ^= b;
    c = (c - rot(b, 16)) | 0;
    a ^= c;
    a = (a - rot(c, 4)) | 0;
    b ^= a;
    b = (b - rot(a, 14)) | 0;
    c ^= b;
    c = (c - rot(b, 24)) | 0;
    return c >>> 0;
}

const u8 = (...values) => Buffer.from(values);
const u16 = (value) => {
    const b = Buffer.alloc(2);
    b.writeUInt16LE(value);
    return b;
};
const u32 = (value) => {
    const b = Buffer.alloc(4);
    b.writeUInt32LE(value);
    return b;
};
const u64 = (value) => {
    const b = Buffer.alloc(8);
    b.writeBigUInt64LE(BigInt(value));
    return b;
};

const types = {
    f32: Buffer.concat([
        u8(0x11, 0x20, 0x1f, 0x00),
        u32(4),
        u16(0),
        u16(32),
        u8(23, 8, 0, 23),
        u32(127),
    ]),
    f64: Buffer.concat([
        u8(0x11, 0x20, 0x3f, 0x00),
        u32(8),
        u16(0),
        u16(64),
        u8(52, 11, 0, 52),
        u32(1023),
    ]),
    // Signed little-endian 64-bit integer (H5T_STD_I64LE).
    i64: Buffer.concat([u8(0x10, 0x08, 0x00, 0x00), u32(8), u16(0), u16(64)]),
    string: (size) => Buffer.concat([u8(0x13, 0x00, 0x00, 0x00), u32(size)]),
};

const dataspace = (dims) =>
    dims.length === 0
        ? u8(2, 0, 0, 0)
        : Buffer.concat([u8(2, dims.length, 0, 1), ...dims.map((d) => u64(d))]);

function message(type, body) {
    return Buffer.concat([u8(type), u16(body.length), u8(0), body]);
}

function attribute(name, value) {
    let type;
    let data;
    if (typeof value === 'string') {
        type = types.string(value.length + 1);
        data = Buffer.concat([Buffer.from(value, 'ascii'), u8(0)]);
    } else if (typeof value === 'bigint') {
        type = types.i64;
        data = Buffer.alloc(8);
        data.writeBigInt64LE(value);
    } else {
        type = types.f64;
        data = Buffer.alloc(8);
        data.writeDoubleLE(value);
    }
    const space = dataspace([]);
    const encodedName = Buffer.concat([Buffer.from(name, 'ascii'), u8(0)]);
    return message(
        0x0c,
        Buffer.concat([
            u8(3, 0),
            u16(encodedName.length),
            u16(type.length),
            u16(space.length),
            u8(0),
            encodedName,
            type,
            space,
            data,
        ]),
    );
}

function objectHeader(messages) {
    const body = Buffer.concat(messages);
    const head = Buffer.concat([
        Buffer.from('OHDR'),
        u8(2, 0x02),
        u32(body.length),
    ]);
    const unsummed = Buffer.concat([head, body]);
    return Buffer.concat([unsummed, u32(lookup3(unsummed))]);
}

// A node is a group ({ attributes, children }) or a dataset ({ type, dims, data }).
function writeHdf5(file, root) {
    const nodes = [];
    const visit = (node) => {
        nodes.push(node);
        for (const child of Object.values(node.children ?? {})) visit(child);
    };
    visit(root);
    // Message sizes do not depend on addresses, so encode once with zero
    // addresses to measure, then again with the real ones.
    const encode = (node) => {
        if (node.children) {
            const linkInfo = message(
                0x02,
                Buffer.concat([u8(0, 0), u64(UNDEF), u64(UNDEF)]),
            );
            const groupInfo = message(0x0a, u8(0, 0));
            const links = Object.entries(node.children).map(([name, child]) =>
                message(
                    0x06,
                    Buffer.concat([
                        u8(1, 0, name.length),
                        Buffer.from(name, 'ascii'),
                        u64(child.address ?? 0),
                    ]),
                ),
            );
            const attributes = Object.entries(node.attributes ?? {}).map(
                ([k, v]) => attribute(k, v),
            );
            // An Attribute Info message lets H5Aget_num_attrs count the compact
            // attributes; without it the count is 0 and CARTA's header reader
            // (Hdf5Attributes.cc) indexes past its header array.
            const attributeInfo = attributes.length
                ? [
                      message(
                          0x15,
                          Buffer.concat([u8(0, 0), u64(UNDEF), u64(UNDEF)]),
                      ),
                  ]
                : [];
            return objectHeader([
                linkInfo,
                groupInfo,
                ...attributeInfo,
                ...links,
                ...attributes,
            ]);
        }
        return objectHeader([
            message(0x01, dataspace(node.dims)),
            message(0x03, types[node.type]),
            message(0x05, u8(3, 0x09)),
            message(
                0x08,
                Buffer.concat([
                    u8(3, 1),
                    u64(node.dataAddress ?? 0),
                    u64(node.data.length),
                ]),
            ),
        ]);
    };
    let offset = 48;
    for (const node of nodes) {
        node.address = offset;
        offset += encode(node).length;
    }
    for (const node of nodes) {
        if (node.data) {
            node.dataAddress = offset;
            offset += node.data.length;
        }
    }
    const superblock = Buffer.concat([
        Buffer.from([0x89, 0x48, 0x44, 0x46, 0x0d, 0x0a, 0x1a, 0x0a]),
        u8(2, 8, 8, 0),
        u64(0),
        u64(UNDEF),
        u64(offset),
        u64(root.address),
    ]);
    const parts = [superblock, u32(lookup3(superblock))];
    for (const node of nodes) parts.push(encode(node));
    for (const node of nodes) if (node.data) parts.push(node.data);
    writeFileSync(new URL(file, import.meta.url), Buffer.concat(parts));
}

const float32 = (values) => {
    const b = Buffer.alloc(values.length * 4);
    values.forEach((v, i) => b.writeFloatLE(v, i * 4));
    return b;
};
const int64 = (values) => {
    const b = Buffer.alloc(values.length * 8);
    values.forEach((v, i) => b.writeBigInt64LE(BigInt(v), i * 8));
    return b;
};

function statistics(values, bins) {
    // Sums are accumulated in double and stored as float32, like fits2idia.
    const finite = values.filter((v) => Number.isFinite(v));
    const min = Math.min(...finite);
    const max = Math.max(...finite);
    const width = (max - min) / bins;
    const histogram = Array(bins).fill(0);
    for (const v of finite)
        histogram[Math.min(bins - 1, Math.floor((v - min) / width))]++;
    return {
        min,
        max,
        sum: finite.reduce((s, v) => s + v, 0),
        sumSq: finite.reduce((s, v) => s + v * v, 0),
        nans: values.length - finite.length,
        histogram,
    };
}

function writeHdf5Cube() {
    const { width, height, depth, bins } = hdf5Cube;
    const planes = [];
    for (let z = 0; z < depth; z++) {
        const plane = [];
        for (let y = 0; y < height; y++)
            for (let x = 0; x < width; x++)
                plane.push(Math.fround(hdf5Cube.value(x, y, z)));
        planes.push(plane);
    }
    const xy = planes.map((plane) => statistics(plane, bins));
    const xyz = statistics(planes.flat(), bins);
    const stats = (list, dims, histogramDims) => ({
        children: {
            MIN: { type: 'f32', dims, data: float32(list.map((s) => s.min)) },
            MAX: { type: 'f32', dims, data: float32(list.map((s) => s.max)) },
            SUM: { type: 'f32', dims, data: float32(list.map((s) => s.sum)) },
            SUM_SQ: {
                type: 'f32',
                dims,
                data: float32(list.map((s) => s.sumSq)),
            },
            NAN_COUNT: {
                type: 'i64',
                dims,
                data: int64(list.map((s) => s.nans)),
            },
            HISTOGRAM: {
                type: 'i64',
                dims: histogramDims,
                data: int64(list.flatMap((s) => s.histogram)),
            },
        },
    });
    const attributes = {
        SCHEMA_VERSION: '0.3',
        HDF5_CONVERTER: 'carta-e2e-lite create-analysis.mjs',
        HDF5_CONVERTER_VERSION: '1',
        SIMPLE: 1n,
        BITPIX: -32n,
        NAXIS: 3n,
        NAXIS1: BigInt(width),
        NAXIS2: BigInt(height),
        NAXIS3: BigInt(depth),
        CTYPE1: 'RA---SIN',
        CTYPE2: 'DEC--SIN',
        CTYPE3: 'FREQ',
        CRPIX1: 8.0,
        CRPIX2: 8.0,
        CRPIX3: 1.0,
        CRVAL1: 180.0,
        CRVAL2: -30.0,
        CRVAL3: 1e9,
        CDELT1: -0.001,
        CDELT2: 0.001,
        CDELT3: -1e9 / 299792.458,
        CUNIT1: 'deg',
        CUNIT2: 'deg',
        CUNIT3: 'Hz',
        BUNIT: 'K',
        RESTFRQ: 1e9,
        SPECSYS: 'LSRK',
    };
    writeHdf5('ana-cube.hdf5', {
        children: {
            0: {
                attributes,
                children: {
                    DATA: {
                        type: 'f32',
                        dims: [depth, height, width],
                        data: float32(planes.flat()),
                    },
                    Statistics: {
                        children: {
                            XY: stats(xy, [depth], [depth, bins]),
                            XYZ: stats([xyz], [], [bins]),
                        },
                    },
                },
            },
        },
    });
}

writeHdf5Cube();
