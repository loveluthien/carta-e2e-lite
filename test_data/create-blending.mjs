import { writeFileSync } from 'node:fs';

// Four 16x16 masks on one TAN grid for color-blending tests. Each pixel is 0
// or 1, so a blended pixel's color is the sum of the layers that are 1 there:
//   blend-red   : x < 8          blend-green : y < 8
//   blend-blue  : 4 <= x < 12    blend-extra : y >= 12
const masks = {
    'blend-red.fits': (x, y) => x < 8,
    'blend-green.fits': (x, y) => y < 8,
    'blend-blue.fits': (x, y) => x >= 4 && x < 12,
    'blend-extra.fits': (x, y) => y >= 12,
};

const card = (key, value) =>
    `${key.padEnd(8)}= ${
        typeof value === 'string'
            ? `'${value.padEnd(8)}'`.padEnd(20)
            : value === true
              ? 'T'.padStart(20)
              : (Number.isInteger(value) &&
                !/^(BITPIX|NAXIS|PCOUNT|GCOUNT)/.test(key)
                    ? `${value}.0`
                    : String(value)
                ).padStart(20)
    }`.padEnd(80);

for (const [name, inside] of Object.entries(masks)) {
    const cards = [
        card('SIMPLE', true),
        card('BITPIX', -32),
        card('NAXIS', 2),
        card('NAXIS1', 16),
        card('NAXIS2', 16),
        card('CTYPE1', 'RA---TAN'),
        card('CTYPE2', 'DEC--TAN'),
        card('CRPIX1', 8.0),
        card('CRPIX2', 8.0),
        card('CRVAL1', 180.0),
        card('CRVAL2', -30.0),
        card('CDELT1', -0.001),
        card('CDELT2', 0.001),
        card('CUNIT1', 'deg'),
        card('CUNIT2', 'deg'),
        card('BUNIT', 'Jy/pixel'),
        'END'.padEnd(80),
    ].join('');
    const header = Buffer.from(
        cards.padEnd(Math.ceil(cards.length / 2880) * 2880),
    );
    const data = Buffer.alloc(2880);
    for (let y = 0; y < 16; y++)
        for (let x = 0; x < 16; x++)
            data.writeFloatBE(inside(x, y) ? 1 : 0, 4 * (y * 16 + x));
    writeFileSync(
        new URL(name, import.meta.url),
        Buffer.concat([header, data]),
    );
}
