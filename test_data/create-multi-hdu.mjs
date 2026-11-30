import { readFileSync, writeFileSync } from 'node:fs';

// Two-HDU FITS: the primary HDU is cube.fits unchanged (16x16x5 K cube) and
// HDU 1 is a 16x16 IMAGE extension named RAMP whose pixel (x, y) equals
// 10 + x + 16 * y. Distinct values let a test prove which HDU was loaded.
const cube = readFileSync(new URL('cube.fits', import.meta.url));

const card = (key, value) => {
    const text =
        typeof value === 'string'
            ? `'${value.padEnd(8)}'`.padEnd(20)
            : typeof value === 'boolean'
              ? (value ? 'T' : 'F').padStart(20)
              : (Number.isInteger(value) &&
                !/^(BITPIX|NAXIS|PCOUNT|GCOUNT)/.test(key)
                    ? `${value}.0`
                    : String(value)
                ).padStart(20);
    return `${key.padEnd(8)}= ${text}`.padEnd(80);
};
const block = (cards) => {
    const text = [...cards, 'END'.padEnd(80)].join('');
    return Buffer.from(text.padEnd(Math.ceil(text.length / 2880) * 2880));
};

const extensionHeader = block([
    card('XTENSION', 'IMAGE'),
    card('BITPIX', -32),
    card('NAXIS', 2),
    card('NAXIS1', 16),
    card('NAXIS2', 16),
    card('PCOUNT', 0),
    card('GCOUNT', 1),
    card('EXTNAME', 'RAMP'),
    card('CTYPE1', 'RA---SIN'),
    card('CTYPE2', 'DEC--SIN'),
    card('CRPIX1', 8.0),
    card('CRPIX2', 8.0),
    card('CRVAL1', 180.0),
    card('CRVAL2', -30.0),
    card('CDELT1', -0.001),
    card('CDELT2', 0.001),
    card('CUNIT1', 'deg'),
    card('CUNIT2', 'deg'),
    card('BUNIT', 'K'),
]);
const data = Buffer.alloc(Math.ceil((16 * 16 * 4) / 2880) * 2880);
for (let y = 0; y < 16; y++)
    for (let x = 0; x < 16; x++)
        data.writeFloatBE(10 + x + 16 * y, 4 * (y * 16 + x));

writeFileSync(
    new URL('multi-hdu.fits', import.meta.url),
    Buffer.concat([cube, extensionHeader, data]),
);
