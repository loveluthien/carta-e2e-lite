# Statistics test plan

**Source:** [`tests/Statistics.spec.ts`](../tests/Statistics.spec.ts) · **Cases:** 4

Statistics for regions across images and Stokes planes, computed polarization components, and recomputation after animating other planes.

## Setup and checks

- Run each Playwright case in a fresh page against the configured CARTA server. Use the existing fixture and helper calls named by the source test.
- Check the requested widget/dialog state, data or store values, and the effect in the image viewer and applicable profiler. Treat a visible canvas alone as insufficient for a numerical result.
- For viewer or profile changes, compare a stable PNG with a reviewed baseline; inspect overlay text and numeric readouts as well.
- For rejected input or a failed operation, verify no unwanted image is created and the user can recover. Exercise every button relevant to the scenario.
- Referenced FITS fixtures: `cube.fits`, `iquv.fits`.
- Current source contains no named PNG baseline check; the table below describes intended outcomes and does not claim any test has passed.

## Cases

| Test (source line)                                                               | Action                                                                                                             | Expected result                                                                                                                                |
| -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| [shows values for regions from multiple images](../tests/Statistics.spec.ts#L27) | Add full-frame rectangles at fixed pixel coordinates in cube.fits and iquv.fits; switch image/region and Stokes Q. | Ten-row statistics table shows independently expected pixel count, sum, mean, min and max for each choice.                                     |
| [shows values for a non-full image region](../tests/Statistics.spec.ts#L84)      | Create a partial rectangle on cube.fits.                                                                           | Region selector shows Region 1; the statistics table reports 168 valid pixels, sum 210.375 K and mean 1.252232142857 K, plus expected min/max. |

## Run

```sh
npm test -- --project=test-group3 tests/Statistics.spec.ts
```

## Computed polarization components

In `iquv.fits`, I, Q, U and V are 1, 2, 3 and 4 × v, so each computed component has a closed form: Ptotal = √29·|v|, Plinear = √13·|v|, PFtotal = ±100√29 %, PFlinear = ±100√13 %, and Pangle = ½·atan2(U, Q) = 28.155° (or −61.845° on column 2). Expected Sum, Mean, Min and Max are computed in the test over all 255 finite pixels, within 1e-6 relative (the backend computes in float32).

| Test                                                                 | Action                                                                                                                                                                      | Expected result                                                                                                                                                        |
| -------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Every computed component matches its Q, U and V formula              | Select each computed component in the Statistics polarization dropdown.                                                                                                     | The dropdown lists Current, Stokes I–V and the five computed components; each matches its formula with units K, % or deg; the viewer stays on Stokes I.                |
| Statistics and histogram are recomputed after animating other planes | With the widget on Current, visit Stokes V on every channel, then show Ptotal and Plinear at channel 3, and Ptotal at channel 1; open the Histogram on Pangle at channel 0. | Each plane shows its own values rather than a cached plane. The Pangle histogram has exactly two non-empty bins, at its ends (16 and 239 pixels), and matches its PNG. |

## Coverage additions

Full-image checks cover all ten statistics. Independently derive RMS, sample standard deviation, SumSq, extrema and flux density (sum times 3.6-arcsecond pixel area). Repeat for Stokes Q at twice the intensity. The widget's pinned Stokes choice must not change the viewer's 1.5 K intensity; attach viewer/table PNGs for full and partial regions.
