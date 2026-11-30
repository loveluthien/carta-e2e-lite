# CASA-image fixtures for tests/FileFormats.spec.ts.
#
# CASA is optional, so this script is not run by create.mjs. The generated
# .image directories are committed. Regenerate them from the test_data folder
# after `node test_data/create.mjs` (it needs cube.fits) with:
#
#   cd test_data && casa --nologger --nogui --log2term --agg -c create-casa-formats.py
#
# Fixtures (all share the cube.fits SIN coordinate system: 16x16 pixels,
# CRPIX 8, CRVAL (180, -30) deg, CDELT -/+0.001 deg, FREQ axis at 1 GHz):
#   fmt-casa-cube.image     float cube, a pixel-for-pixel copy of cube.fits
#                           (channel z, pixel (x, y) = s[z] * (1 + y/16), column
#                           2 uses s = -2..2, pixel (1, 1) is NaN)
#   fmt-complex.image       complex [16, 16, 1]: amplitude 1 + x/4 and phase
#                           (y - 7.5) * pi / 8 radians
#   fmt-int.image           Int [16, 16, 1]: pixel (x, y) = x + 16 * y
#   fmt-casa-pv.image       PV image cut from fmt-casa-cube.image along row 8,
#                           x = 2 .. 13 (ia.pv)
#   fmt-casa-uv.image       amplitude of the spatial FFT of fmt-casa-cube.image
#                           channel 0 (ia.fft): a UU/VV (uv-plane) image
import os
import shutil

import numpy as np
import casatools

here = os.path.dirname(os.path.abspath(__file__)) if '__file__' in globals() else os.getcwd()
ia = casatools.image()
tb = casatools.table()


def path(name):
    return os.path.join(here, name)


def fresh(name):
    target = path(name)
    if os.path.exists(target):
        shutil.rmtree(target)
    return target


def drop_locks(name):
    for root, _, files in os.walk(path(name)):
        for f in files:
            if f == 'table.lock':
                os.remove(os.path.join(root, f))


# Float cube: same pixels and WCS as cube.fits through the CASA image writer.
cube = fresh('fmt-casa-cube.image')
ia.fromfits(outfile=cube, infile=path('cube.fits'), overwrite=True)
csys = ia.coordsys().torecord()
ia.close()

# Complex image: pixel order is [x, y, channel].
x = np.arange(16, dtype=float)[:, None, None]
y = np.arange(16, dtype=float)[None, :, None]
amplitude = 1 + x / 4 + 0 * y
phase = (y - 7.5) * np.pi / 8 + 0 * x
pixels = (amplitude * np.exp(1j * phase)).astype(np.complex64)
ia.fromarray(outfile=fresh('fmt-complex.image'), pixels=pixels, csys=csys, overwrite=True)
ia.setbrightnessunit('Jy/beam')
ia.close()

# Int image: casatools only writes float/complex images, so build the Int
# PagedImage table from a float template with the same keywords.
template = fresh('fmt-int-template.image')
ia.fromarray(outfile=template, pixels=np.zeros((16, 16, 1), dtype=np.float32), csys=csys, overwrite=True)
ia.setbrightnessunit('count')
ia.close()
tb.open(template)
keywords = tb.getkeywords()
desc = tb.getcoldesc('map')
dminfo = tb.getdminfo()
info = tb.info()
tb.close()
desc['valueType'] = 'int'
integer = fresh('fmt-int.image')
tb.create(integer, {'map': desc}, dminfo=dminfo)
tb.addrows(1)
tb.putcell('map', 0, (np.arange(16)[:, None, None] + 16 * np.arange(16)[None, :, None]).astype(np.int32))
for key, value in keywords.items():
    if key != 'logtable':
        tb.putkeyword(key, value)
tb.putinfo(info)
tb.close()
shutil.rmtree(template)

# PV image from the CASA cube along row 8 (0-based pixels 2..13).
ia.open(cube)
pv = ia.pv(outfile=fresh('fmt-casa-pv.image'), start=[2, 8], end=[13, 8], overwrite=True)
pv.done()
# UV image: FFT amplitude of the spatial plane of channel 0.
channel0 = ia.subimage(region=casatools.regionmanager().box(blc=[0, 0, 0], trc=[15, 15, 0]), dropdeg=True)
ia.close()
channel0.fft(amp=fresh('fmt-casa-uv.image'), axes=[0, 1])
channel0.done()

for name in ['fmt-casa-cube.image', 'fmt-complex.image', 'fmt-int.image', 'fmt-casa-pv.image', 'fmt-casa-uv.image']:
    drop_locks(name)
    print('wrote', name)
