import { test, expect, type Locator, type Page } from '@playwright/test';
import { PlaywrightDevPage, pixel } from '../utilities';

async function checkDerivedStatistics(table: Locator, scale = 1) {
    const samples = Array.from({ length: 256 }, (_, index) => {
        const x = index % 16;
        const y = Math.floor(index / 16);
        return x === 1 && y === 1
            ? NaN
            : (x === 2 ? -2 : 1) * (1 + y / 16) * scale;
    }).filter(Number.isFinite);
    const sum = samples.reduce((total, value) => total + value, 0);
    const sumSq = samples.reduce((total, value) => total + value ** 2, 0);
    const expected = {
        RMS: Math.sqrt(sumSq / samples.length),
        StdDev: Math.sqrt(
            (sumSq - sum ** 2 / samples.length) / (samples.length - 1),
        ),
        SumSq: sumSq,
        Extrema: Math.min(...samples),
        FluxDensity: sum * 3.6 ** 2,
    };
    for (const [name, value] of Object.entries(expected)) {
        const cell = table
            .locator('tbody tr')
            .filter({
                has: table.page().getByRole('cell', { name, exact: true }),
            })
            .locator('td')
            .nth(1);
        await expect
            .poll(async () => Number.parseFloat(await cell.innerText()))
            .toBeCloseTo(value, 7);
    }
    // With Kelvin units CARTA integrates over the 3.6-arcsecond pixels,
    // rather than applying a Jy/beam conversion.
}

async function createFullImageRegion(page: Page, filename: string) {
    await expect(
        page.locator('.region-stage > .konvajs-content > canvas').last(),
    ).toBeVisible();
    await expect
        .poll(() =>
            page.evaluate(
                (name) =>
                    (window as any).app.frames.some(
                        (frame: any) => frame.filename === name,
                    ),
                filename,
            ),
        )
        .toBe(true);
    await page.evaluate(async (name) => {
        const frame = (window as any).app.frames.find(
            (candidate: any) => candidate.filename === name,
        );
        // addRegionAsync uses a rectangle center and size; these coordinates
        // cover the full 16x16 mock image deterministically.
        await frame.regionSet.addRegionAsync(3, [
            { x: 8, y: 8 },
            { x: 16, y: 16 },
        ]);
    }, filename);
}

async function createPartialImageRegion(page: Page, canvas: Locator) {
    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();

    await page.getByTestId('rectangle-region-shortcut-button').click();
    await canvas.dragTo(canvas, {
        sourcePosition: { x: box!.width * 0.25, y: box!.height * 0.25 },
        targetPosition: { x: box!.width * 0.75, y: box!.height * 0.75 },
    });
}

test.describe('Statistics Widget', () => {
    test('Shows values for regions from multiple images', async ({
        page,
    }, testInfo) => {
        const carta = new PlaywrightDevPage(page);

        await carta.goto();
        await carta.loadImage('cube.fits');
        await createFullImageRegion(page, 'cube.fits');

        await carta.loadImage('iquv.fits', true);
        await createFullImageRegion(page, 'iquv.fits');

        await carta.selectMenuItem('Widgets', 'Statistics Widget');
        const widget = page.getByTestId('stats-0-content');
        const table = widget.getByTestId('statistics-table');
        const image = widget.getByTestId('image-dropdown');
        const region = widget.getByTestId('region-dropdown');

        await expect(table).toBeVisible();
        await expect(table.locator('tbody tr')).toHaveCount(10);

        const value = (name: string) =>
            table
                .locator('tbody tr')
                .filter({ hasText: new RegExp(`^${name}`) })
                .locator('td')
                .nth(1);

        await image.selectOption('0');
        await region.selectOption('1');
        await expect(value('NumPixels')).toHaveText(
            '2.550000000000e+2 pixel(s)',
        );
        await expect(value('Sum')).toHaveText('3.044375000000e+2 K');
        await expect(value('Mean')).toHaveText('1.193872549020e+0 K');
        await expect(value('Min')).toHaveText('-3.875000000000e+0 K');
        await expect(value('Max')).toHaveText('1.937500000000e+0 K');
        await checkDerivedStatistics(table);

        await image.selectOption('1');
        await region.selectOption('2');
        await expect(value('NumPixels')).toHaveText(
            '2.550000000000e+2 pixel(s)',
        );
        await expect(value('Sum')).toHaveText('3.044375000000e+2 K');

        const stokes = widget.getByTestId('polarization-dropdown');
        await stokes.selectOption({ label: 'Stokes Q' });
        await expect(value('Sum')).toHaveText('6.088750000000e+2 K');
        await expect(value('Mean')).toHaveText('2.387745098039e+0 K');
        await expect(value('Min')).toHaveText('-7.750000000000e+0 K');
        await expect(value('Max')).toHaveText('3.875000000000e+0 K');
        await checkDerivedStatistics(table, 2);
        // A widget's pinned Stokes selection must not change the viewer plane.
        expect(await pixel(page, 8, 8, true)).toBeCloseTo(1.5, 5);
        await testInfo.attach('statistics-stokes-q.png', {
            body: await page.screenshot(),
            contentType: 'image/png',
        });
    });

    test('Shows values for a non-full image region', async ({
        page,
    }, testInfo) => {
        const carta = new PlaywrightDevPage(page);

        await carta.goto();
        await carta.loadImage('cube.fits');
        const canvas = page
            .locator('.region-stage > .konvajs-content > canvas')
            .first();
        await createPartialImageRegion(page, canvas);

        await carta.selectMenuItem('Widgets', 'Statistics Widget');
        const widget = page.getByTestId('stats-0-content');
        const table = widget.getByTestId('statistics-table');
        const region = widget.getByTestId('region-dropdown');

        await expect(table).toBeVisible();
        await region.selectOption('1');
        await expect(region).toHaveValue('1');
        const value = (name: string) =>
            table
                .locator('tbody tr')
                .filter({ hasText: new RegExp(`^${name}`) })
                .locator('td')
                .nth(1);

        await expect(value('NumPixels')).toHaveText(
            '1.680000000000e+2 pixel(s)',
        );
        await expect(value('Sum')).toHaveText('2.103750000000e+2 K');
        await expect(value('Mean')).toHaveText('1.252232142857e+0 K');
        await expect(value('Min')).toHaveText('-3.875000000000e+0 K');
        await expect(value('Max')).toHaveText('1.937500000000e+0 K');
        expect(await pixel(page, 8, 8, true)).toBeCloseTo(1.5, 5);
        await testInfo.attach('statistics-partial-region.png', {
            body: await page.screenshot(),
            contentType: 'image/png',
        });
    });
});

// iquv.fits: I, Q, U, V = 1, 2, 3, 4 x v, where at channel z
// v(x, y) = spectrum(x)[z] * (1 + y/16), spectrum = [-2,-1,0,1,2] for column
// x = 2 and [1,2,4,8,16] elsewhere, with a NaN at (1, 1).
function computedSamples(component: string, channel: number) {
    const values: number[] = [];
    for (let y = 0; y < 16; y++)
        for (let x = 0; x < 16; x++) {
            if (x === 1 && y === 1) continue;
            const spectrum = x === 2 ? [-2, -1, 0, 1, 2] : [1, 2, 4, 8, 16];
            const v = spectrum[channel] * (1 + y / 16);
            const [i, q, u, w] = [v, 2 * v, 3 * v, 4 * v];
            const total = Math.sqrt(q * q + u * u + w * w);
            const linear = Math.sqrt(q * q + u * u);
            const value = {
                Ptotal: total,
                Plinear: linear,
                PFtotal: (100 * total) / i,
                PFlinear: (100 * linear) / i,
                Pangle: (0.5 * Math.atan2(u, q) * 180) / Math.PI,
            }[component]!;
            if (Number.isFinite(value)) values.push(value);
        }
    const sum = values.reduce((a, b) => a + b, 0);
    return {
        values,
        Sum: sum,
        Mean: sum / values.length,
        Min: Math.min(...values),
        Max: Math.max(...values),
    };
}

function statsValue(table: Locator, name: string) {
    return table
        .locator('tbody tr')
        .filter({ hasText: new RegExp(`^${name}`) })
        .locator('td')
        .nth(1);
}

// Within 1e-6 relative: the backend computes in float32.
async function expectStats(table: Locator, expected: Record<string, number>) {
    for (const name of ['Sum', 'Mean', 'Min', 'Max']) {
        const want = expected[name];
        await expect
            .poll(async () =>
                Math.abs(
                    Number.parseFloat(
                        await statsValue(table, name).innerText(),
                    ) - want,
                ),
            )
            .toBeLessThan(Math.max(1e-9, Math.abs(want) * 1e-6));
    }
}

test.describe('Computed polarization statistics', () => {
    test.setTimeout(60_000);

    test('Every computed component matches its Q, U and V formula', async ({
        page,
    }) => {
        const carta = new PlaywrightDevPage(page);
        await carta.goto();
        await carta.loadImage('iquv.fits');
        await createFullImageRegion(page, 'iquv.fits');
        await carta.selectMenuItem('Widgets', 'Statistics Widget');
        const widget = page.getByTestId('stats-0-content');
        const table = widget.getByTestId('statistics-table');
        await widget.getByTestId('region-dropdown').selectOption('1');
        const stokes = widget.getByTestId('polarization-dropdown');
        await expect(stokes.locator('option')).toHaveText([
            'Current',
            'Stokes I',
            'Stokes Q',
            'Stokes U',
            'Stokes V',
            'Ptotal',
            'Plinear',
            'PFtotal',
            'PFlinear',
            'Pangle',
        ]);
        for (const [component, unit] of [
            ['Ptotal', 'K'],
            ['Plinear', 'K'],
            ['PFtotal', '%'],
            ['PFlinear', '%'],
            ['Pangle', 'deg'],
        ] as const) {
            await stokes.selectOption({ label: component });
            const expected = computedSamples(component, 0);
            await expect(statsValue(table, 'NumPixels')).toHaveText(
                '2.550000000000e+2 pixel(s)',
            );
            await expectStats(table, expected);
            await expect(statsValue(table, 'Mean')).toContainText(unit);
        }
        // The viewer stays on Stokes I while the widget shows Pangle.
        expect(await pixel(page, 8, 8, true)).toBeCloseTo(1.5, 5);
    });

    test('Statistics and histogram are recomputed after animating other planes', async ({
        page,
    }) => {
        const carta = new PlaywrightDevPage(page);
        await carta.goto();
        await carta.loadImage('iquv.fits');
        await createFullImageRegion(page, 'iquv.fits');
        await carta.selectMenuItem('Widgets', 'Statistics Widget');
        const widget = page.getByTestId('stats-0-content');
        const table = widget.getByTestId('statistics-table');
        await widget.getByTestId('region-dropdown').selectOption('1');
        await expect(widget.getByTestId('polarization-dropdown')).toHaveValue(
            'z',
        );
        const setPlane = (stokes: string, channel: number) =>
            page.evaluate(
                ({ stokes, channel }) => {
                    const frame = (window as any).app.activeFrame;
                    // Real planes use their index; computed ones their enum.
                    const index = frame.polarizationInfo.indexOf(stokes);
                    frame.setChannels(
                        channel,
                        index < frame.frameInfo.fileInfoExtended.stokes
                            ? index
                            : frame.polarizations[index],
                        true,
                    );
                },
                { stokes, channel },
            );

        // Visit Stokes V on every channel, then Ptotal on channel 3: the
        // widget must show Ptotal(3), not a cached plane.
        for (const channel of [0, 1, 2, 3, 4]) {
            await setPlane('Stokes V', channel);
            await expect
                .poll(() =>
                    page.evaluate(
                        () => (window as any).app.activeFrame.channel,
                    ),
                )
                .toBe(channel);
        }
        await setPlane('Stokes V', 0);
        await setPlane('Ptotal', 3);
        await expectStats(table, computedSamples('Ptotal', 3));
        await setPlane('Plinear', 3);
        await expectStats(table, computedSamples('Plinear', 3));
        await setPlane('Ptotal', 1);
        await expectStats(table, computedSamples('Ptotal', 1));

        // Pangle on channel 0 has two values: 28.155 deg on 239 pixels and
        // -61.845 deg on the 16 pixels of column 2.
        await carta.selectMenuItem('Widgets', 'Histogram Widget');
        await setPlane('Pangle', 0);
        const histogram = () =>
            page.evaluate(() => {
                const app = (window as any).app;
                const frame = app.activeFrame;
                const index = frame.requiredPolarizationIndex;
                const key =
                    index >= frame.frameInfo.fileInfoExtended.stokes
                        ? frame.polarizations[index]
                        : index;
                const data = app.regionHistograms
                    .get(frame.frameInfo.fileId)
                    ?.get(-1)
                    ?.get(key)?.histograms;
                return data ? (Array.from(data.bins) as number[]) : [];
            });
        await expect
            .poll(async () => {
                const bins = await histogram();
                return bins.length
                    ? [
                          bins[0],
                          bins[bins.length - 1],
                          bins.slice(1, -1).reduce((a, b) => a + b, 0),
                      ]
                    : [];
            })
            .toEqual([16, 239, 0]);
        await expectStats(table, computedSamples('Pangle', 0));
        await expect(
            page.locator('.histogram-widget .histogram-plot'),
        ).toHaveScreenshot('pangle-histogram.png', { maxDiffPixelRatio: 0.02 });
    });
});
