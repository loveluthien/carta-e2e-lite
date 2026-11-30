import { mkdirSync, writeFileSync } from 'node:fs';

// Region files in the dialects written by CASA viewer, ds9 and by hand, for
// cube.fits (16x16 SIN, CRPIX 8 (1-based), CRVAL 180/-30, CDELT 0.001 deg).
// They use syntax that CARTA's own exporter never writes: global lines,
// sexagesimal coordinates (CASA's dotted declinations), corner boxes, circles,
// ds9 lines without a header, and ds9's 1-based image coordinates.
//
// Every file describes the same shapes in 0-based image pixels:
//   point (7, 7); rectangle center (4, 10) size 3 x 5; ellipse (11, 4) with
//   semi-axes 3 x 1.5 at 30 deg; polygon (2,2) (6,2) (4,5); circle (12, 12) r 2.
const dir = new URL('regions/', import.meta.url);
mkdirSync(dir, { recursive: true });

const rad = Math.PI / 180;
const [ra0, dec0, cdelt, crpix0] = [180, -30, 0.001, 7];
// Inverse SIN projection: 0-based pixel -> (RA, Dec) in degrees.
function world(px, py) {
    const l = -(px - crpix0) * cdelt * rad;
    const m = (py - crpix0) * cdelt * rad;
    const n = Math.sqrt(1 - l * l - m * m);
    const d0 = dec0 * rad;
    const ra = ra0 + Math.atan2(l, n * Math.cos(d0) - m * Math.sin(d0)) / rad;
    const dec = Math.asin(m * Math.cos(d0) + n * Math.sin(d0)) / rad;
    return [ra, dec];
}
const pad = (v, width, digits) => v.toFixed(digits).padStart(width, '0');
// Round in the smallest unit first so 59.9999 never prints as 60.
function split(value, digits) {
    const scale = 10 ** digits;
    const total = Math.round(value * 3600 * scale);
    const whole = Math.floor(total / (3600 * scale));
    const minutes = Math.floor((total - whole * 3600 * scale) / (60 * scale));
    const seconds =
        (total - whole * 3600 * scale - minutes * 60 * scale) / scale;
    return [whole, minutes, seconds];
}
function hms(deg) {
    const [h, m, s] = split((((deg % 360) + 360) % 360) / 15, 4);
    return `${pad(h, 2, 0)}:${pad(m, 2, 0)}:${pad(s, 7, 4)}`;
}
function dms(deg, sep = ':') {
    const [d, m, s] = split(Math.abs(deg), 3);
    return `${deg < 0 ? '-' : '+'}${pad(d, 2, 0)}${sep}${pad(m, 2, 0)}${sep}${pad(s, 6, 3)}`;
}
const arcsec = (px) => +(px * cdelt * 3600).toFixed(4);
const sexa = (px, py, sep) => {
    const [ra, dec] = world(px, py);
    return `${hms(ra)}, ${dms(dec, sep)}`;
};
const deg = (px, py) =>
    world(px, py)
        .map((v) => v.toFixed(8))
        .join(',');

const files = {
    // CASA viewer: global coord line, sexagesimal with dotted Dec, corner box.
    'casaviewer-world.crtf': [
        '#CRTFv0 CASA Version 6.6.0-20',
        'global coord=J2000',
        `symbol [[${sexa(7, 7, '.')}], .] linewidth=1, linestyle=-, symsize=1, symthick=1, color=green, font="DejaVu Sans", fontsize=11, fontstyle=normal, usetex=false`,
        `box [[${sexa(2.5, 7.5, '.')}], [${sexa(5.5, 12.5, '.')}]] linewidth=1, linestyle=-, color=green`,
        `ellipse [[${sexa(11, 4, '.')}], [${arcsec(3)}arcsec, ${arcsec(1.5)}arcsec], 30deg] linewidth=1, linestyle=-, color=green`,
        `poly [[${sexa(2, 2, '.')}], [${sexa(6, 2, '.')}], [${sexa(4, 5, '.')}]] linewidth=1, linestyle=-, color=green`,
        `circle [[${sexa(12, 12, '.')}], ${arcsec(2)}arcsec] linewidth=1, linestyle=-, color=green`,
    ],
    // Written by hand: bare pixel coordinates, no global or style keywords.
    'handmade-image.crtf': [
        '#CRTFv0',
        'symbol [[7pix, 7pix], .]',
        'centerbox [[4pix, 10pix], [3pix, 5pix]]',
        'ellipse [[11pix, 4pix], [3pix, 1.5pix], 30deg]',
        'poly [[2pix, 2pix], [6pix, 2pix], [4pix, 5pix]]',
        'circle [[12pix, 12pix], 2pix]',
    ],
    // ds9 v8 export: header, global line, fk5 sexagesimal with colons.
    'ds9-fk5.reg': [
        '# Region file format: DS9 version 4.1',
        'global color=green dashlist=8 3 width=1 font="helvetica 10 normal roman" select=1 highlite=1 dash=0 fixed=0 edit=1 move=1 delete=1 include=1 source=1',
        'fk5',
        `point(${sexa(7, 7, ':').replace(', ', ',')}) # point=x`,
        `box(${sexa(4, 10, ':').replace(', ', ',')},${arcsec(3)}",${arcsec(5)}",0)`,
        `ellipse(${sexa(11, 4, ':').replace(', ', ',')},${arcsec(3)}",${arcsec(1.5)}",120)`,
        `polygon(${[sexa(2, 2, ':'), sexa(6, 2, ':'), sexa(4, 5, ':')].join(',').replaceAll(', ', ',')})`,
        `circle(${sexa(12, 12, ':').replace(', ', ',')},${arcsec(2)}")`,
    ],
    // ds9 lines without the header: system prefix on each line, decimal degrees.
    'ds9-noheader.reg': [
        `fk5;point(${deg(7, 7)})`,
        `fk5;box(${deg(4, 10)},${arcsec(3)}",${arcsec(5)}",0)`,
        `fk5;ellipse(${deg(11, 4)},${arcsec(3)}",${arcsec(1.5)}",120)`,
        `fk5;polygon(${deg(2, 2)},${deg(6, 2)},${deg(4, 5)})`,
        `fk5;circle(${deg(12, 12)},${arcsec(2)}")`,
    ],
    // ds9 image coordinates are 1-based.
    'ds9-image.reg': [
        '# Region file format: DS9 version 4.1',
        'global color=green width=1 select=1 highlite=1 dash=0 fixed=0 edit=1 move=1 delete=1 include=1 source=1',
        'image',
        'point(8,8) # point=x',
        'box(5,11,3,5,0)',
        'ellipse(12,5,3,1.5,120)',
        'polygon(3,3,7,3,5,6)',
        'circle(13,13,2)',
    ],
};
for (const [name, lines] of Object.entries(files))
    writeFileSync(new URL(name, dir), lines.join('\n') + '\n');
