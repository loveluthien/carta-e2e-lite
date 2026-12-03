import { test, expect, type Locator, type Page } from '@playwright/test';
import { PlaywrightDevPage, renderedPixelRgb } from '../utilities';

const widget = (page: Page) => page.locator('.channel-map-control-containers');
const field = (page: Page, label: string) =>
    widget(page).locator('.bp6-form-group').filter({ hasText: label });
const labels = (page: Page) => page.locator('.channel-map-label-span');
const startChannel = (page: Page) =>
    widget(page).getByRole('spinbutton', { name: 'Start channel' });
const channelStep = (page: Page) =>
    widget(page).getByRole('spinbutton', { name: 'Channel step' });
const mapButtons = (page: Page) =>
    widget(page).locator('.channel-map-channel-control-buttons button');
const spinButtons = (page: Page, label: string) =>
    field(page, label).locator('.bp6-button-group.bp6-vertical button');

async function setNumber(input: Locator, value: number) {
    await input.fill(String(value));
    await input.press('Enter');
    await input.press('Tab');
}

async function expectChannels(page: Page, channels: number[]) {
    await expect(labels(page)).toHaveText(channels.map(String));
    // Channel selection is debounced; labels alone can precede the histogram.
    await expect
        .poll(() =>
            page.evaluate((channels) => {
                const frame = (window as any).app.activeFrame;
                return (
                    channels.includes(frame.channel) &&
                    frame.requiredChannel === frame.channel &&
                    frame.renderConfig.histChannel === frame.channel
                );
            }, channels),
        )
        .toBe(true);
}

async function toggle(page: Page, label: string) {
    await field(page, label).locator('.bp6-control-indicator').first().click();
}

async function openMap(page: Page) {
    const carta = new PlaywrightDevPage(page);
    await carta.goto();
    await carta.loadImage('cube.fits');
    await carta.selectMenuItem('Widgets', 'Channel Map Control');
    await toggle(page, 'Enable channel map mode');
    await expect(labels(page)).toHaveCount(4);
    return carta;
}

async function openSteppedMap(page: Page) {
    const carta = await openMap(page);
    await page.getByTestId('animator-0-header-title').click();
    await toggle(page, 'Show channel string');
    await page.evaluate(() => {
        const app = (window as any).app;
        app.preferenceStore.preferences.set('pixelGridVisible', false);
        const config = app.activeFrame.renderConfig;
        config.setColorMap('gray');
        config.setScaling(0);
        config.setCustomScale(0, 12);
    });
    await expect(channelStep(page)).toHaveValue('1');
    await spinButtons(page, 'Channel step').first().click();
    await expect(channelStep(page)).toHaveValue('2');
    return carta;
}

async function expectMapPanelColors(page: Page, grayLevels: number[]) {
    await expect
        .poll(() =>
            page
                .locator('#raster-canvas')
                .evaluate((canvas: HTMLCanvasElement, panelCount) => {
                    const context = canvas.getContext('2d')!;
                    // Sample above each midline to stay inside a FITS pixel.
                    return [
                        [0.25, 0.22],
                        [0.75, 0.22],
                        [0.25, 0.72],
                    ]
                        .slice(0, panelCount)
                        .map(([x, y]) =>
                            Array.from(
                                context.getImageData(
                                    Math.floor(canvas.width * x),
                                    Math.floor(canvas.height * y),
                                    1,
                                    1,
                                ).data,
                            ),
                        );
                }, grayLevels.length),
        )
        .toEqual(
            grayLevels.map((level) => [
                expect.closeTo(level, -1),
                expect.closeTo(level, -1),
                expect.closeTo(level, -1),
                255,
            ]),
        );
}

async function panelPixels(page: Page) {
    return page
        .locator('#raster-canvas')
        .evaluate((canvas: HTMLCanvasElement) => {
            const context = canvas.getContext('2d')!;
            // Sample above each midline to stay inside a FITS pixel.
            return [
                [0.25, 0.22],
                [0.75, 0.22],
                [0.25, 0.72],
                [0.75, 0.72],
            ].map(([x, y]) =>
                Array.from(
                    context.getImageData(
                        Math.floor(canvas.width * x),
                        Math.floor(canvas.height * y),
                        1,
                        1,
                    ).data,
                ),
            );
        });
}

test.describe('Channel Map Widget', () => {
    test.setTimeout(90000);
    test.beforeEach(async ({ page }) => page.setDefaultTimeout(10000));

    test('Shows an empty state without an image', async ({ page }) => {
        const carta = new PlaywrightDevPage(page);
        await carta.goto();
        await page
            .getByTestId('file-browser-dialog-header-close-button')
            .click();
        await carta.selectMenuItem('Widgets', 'Channel Map Control');

        await expect(widget(page)).toContainText('No file loaded');
        await expect(
            page.getByTestId('channel-map-control-0-header-title'),
        ).toBeVisible();
    });

    test('Navigates channels and pages, resizes the grid, and rejects invalid input', async ({
        page,
    }) => {
        const carta = await openMap(page);
        await toggle(page, 'Show channel string');
        const columns = widget(page).getByRole('spinbutton', {
            name: 'Number of columns',
        });
        const rows = widget(page).getByRole('spinbutton', {
            name: 'Number of rows',
        });
        await expect(columns).toHaveValue('2');
        await expect(rows).toHaveValue('2');
        await setNumber(rows, 1);
        await expectChannels(page, [0, 1]);
        await spinButtons(page, 'Number of rows').first().click();
        await expectChannels(page, [0, 1, 2, 3]);
        await spinButtons(page, 'Number of rows').last().click();
        await expectChannels(page, [0, 1]);

        const buttons = mapButtons(page);
        await expect(buttons).toHaveCount(4);
        await buttons.nth(0).click(); // previous page at the lower bound
        await expect(startChannel(page)).toHaveValue('0');
        await buttons.nth(1).click(); // previous channel at the lower bound
        await expect(startChannel(page)).toHaveValue('0');
        await buttons.nth(2).click();
        await expectChannels(page, [1, 2]);
        await buttons.nth(3).click();
        await expectChannels(page, [3, 4]);
        await buttons.nth(2).click();
        await expectChannels(page, [4]);
        await buttons.nth(3).click(); // no channel beyond the cube
        await expect(startChannel(page)).toHaveValue('4');
        await buttons.nth(1).click();
        await buttons.nth(0).click();
        await expectChannels(page, [1, 2]);

        await setNumber(startChannel(page), 99);
        await expectChannels(page, [1, 2]);
        await setNumber(startChannel(page), 0);
        await spinButtons(page, 'Start channel').first().click();
        await expectChannels(page, [1, 2]);
        await spinButtons(page, 'Start channel').last().click();
        await expectChannels(page, [0, 1]);
        const slider = field(page, 'Start channel').getByRole('slider');
        await slider.focus();
        await slider.press('Home');
        await slider.press('ArrowRight');
        await slider.press('ArrowRight');
        await expectChannels(page, [2, 3]);
        await slider.press('ArrowLeft');
        await slider.press('ArrowLeft');
        await expect(startChannel(page)).toHaveValue('0');
        await setNumber(columns, 1);
        await expectChannels(page, [0]);
        await spinButtons(page, 'Number of columns').first().click();
        await expectChannels(page, [0, 1]);
        await spinButtons(page, 'Number of columns').last().click();
        await expectChannels(page, [0]);
        await carta.closeWidget('channel-map-control');
        await page.mouse.move(0, 0);
        await expect(page.getByTestId('viewer-div')).toHaveScreenshot(
            'ChannelMap-Navigation.png',
        );
    });

    test('Renders sparse channels and shares stepped navigation with the Animator', async ({
        page,
    }) => {
        const carta = await openSteppedMap(page);
        const animator = page.getByTestId('animator-control-input');
        await expect(animator).toHaveValue('2');
        await expect(animator).toBeDisabled();
        await expectChannels(page, [0, 2, 4]);
        await expectMapPanelColors(page, [32, 128, 255]);

        await labels(page).nth(1).click({ force: true });
        await page.getByTestId('animator-next-button').click();
        await expect(labels(page).nth(2)).toHaveCSS(
            'border-color',
            'rgb(255, 0, 0)',
        );
        await page.getByTestId('animator-previous-button').click();
        await expect(labels(page).nth(1)).toHaveCSS(
            'border-color',
            'rgb(255, 0, 0)',
        );

        const rows = widget(page).getByRole('spinbutton', {
            name: 'Number of rows',
        });
        await setNumber(rows, 1);
        await expectChannels(page, [0, 2]);
        const buttons = mapButtons(page);
        await buttons.nth(2).click();
        await expectChannels(page, [2, 4]);
        await buttons.nth(1).click();
        await expectChannels(page, [0, 2]);
        await buttons.nth(3).click();
        await expectChannels(page, [4]);
        await buttons.nth(0).click();
        await expectChannels(page, [0, 2]);

        await setNumber(rows, 2);
        await spinButtons(page, 'Channel step').last().click();
        await expectChannels(page, [0, 1, 2, 3]);
        await setNumber(channelStep(page), 2);
        await expectChannels(page, [0, 2, 4]);
        await carta.closeWidget('channel-map-control');
        await page.mouse.move(0, 0);
        await expectMapPanelColors(page, [32, 128, 255]);
        await expect(page.getByTestId('viewer-div')).toHaveScreenshot(
            'ChannelMap-StepTwo.png',
        );
    });

    test('Keeps the rendered grid when Channel step input is below the minimum', async ({
        page,
    }) => {
        await openSteppedMap(page);
        await expectChannels(page, [0, 2, 4]);
        await expectMapPanelColors(page, [32, 128, 255]);
        const raster = page.locator('#raster-canvas');
        const before = await raster.evaluate((canvas: HTMLCanvasElement) =>
            canvas.toDataURL('image/png'),
        );

        await setNumber(channelStep(page), 0.5);
        await expectChannels(page, [0, 2, 4]);
        await expect(channelStep(page)).toHaveAttribute('aria-valuenow', '2');
        await expectMapPanelColors(page, [32, 128, 255]);
        const after = await raster.evaluate((canvas: HTMLCanvasElement) =>
            canvas.toDataURL('image/png'),
        );
        expect(after === before, 'The raster PNG should stay unchanged').toBe(
            true,
        );

        await setNumber(channelStep(page), 3);
        await expectChannels(page, [0, 3]);
        await expectMapPanelColors(page, [32, 255]);
    });

    test('Keeps the last stepped channel selected when the Animator moves past the cube', async ({
        page,
    }) => {
        const carta = await openSteppedMap(page);
        await setNumber(startChannel(page), 1);
        await expectChannels(page, [1, 3]);
        await labels(page).nth(1).click({ force: true });
        const slider = page.getByTestId('animator-slider').getByRole('slider');
        await expect(slider).toHaveAttribute('aria-valuenow', '3');
        await page.getByTestId('animator-next-button').click();
        await expect(slider).toHaveAttribute('aria-valuenow', '3');
        await expectChannels(page, [1, 3]);
        await carta.closeWidget('channel-map-control');
        await page.mouse.move(0, 0);
        await expectMapPanelColors(page, [64, 255]);
        const viewer = page.getByTestId('viewer-div');
        await expect(viewer).toHaveScreenshot('ChannelMap-StepBoundary.png');

        await slider.press('ArrowRight');
        await expectChannels(page, [1, 3]);
        await expect(slider).toHaveAttribute('aria-valuenow', '3');
        await expectMapPanelColors(page, [64, 255]);
        await slider.blur();
        await expect(viewer).toHaveScreenshot('ChannelMap-StepBoundary.png');
    });

    test('Stops playback on entry and resumes from the selected channel after exit', async ({
        page,
    }) => {
        const carta = new PlaywrightDevPage(page);
        await carta.goto();
        await carta.loadImage('cube.fits');
        await page.getByTestId('animator-0-header-title').click();
        await page.evaluate(() => {
            const app = (window as any).app;
            app.preferenceStore.preferences.set('pixelGridVisible', false);
            const config = app.activeFrame.renderConfig;
            config.setColorMap('gray');
            config.setScaling(0);
            config.setCustomScale(2, 3);
        });
        const play = page.getByTestId('animator-play-stop-button');
        const mapMode = page.getByTestId(
            'image-view-header-channel-map-button',
        );
        const channel = page.getByTestId('animator-slider').getByRole('slider');
        await expect(channel).toHaveText('0');
        await expect
            .poll(() => renderedPixelRgb(page, 8, 8))
            .toEqual([0, 0, 0, 255]);

        await play.click();
        await expect(channel).not.toHaveText('0');
        await expect
            .poll(() => renderedPixelRgb(page, 8, 8))
            .toEqual([255, 255, 255, 255]);
        await mapMode.click();
        await expect(play).toBeDisabled();
        await expect
            .poll(() =>
                page.evaluate(
                    () => (window as any).app.animatorStore.isAnimationActive,
                ),
            )
            .toBe(false);

        await carta.selectMenuItem('Widgets', 'Channel Map Control');
        await toggle(page, 'Show channel string');
        await setNumber(startChannel(page), 1);
        await expectChannels(page, [1, 2, 3, 4]);
        await expect(labels(page).first()).toHaveCSS(
            'border-color',
            'rgb(255, 0, 0)',
        );
        await carta.closeWidget('channel-map-control');
        await page.mouse.move(0, 0);
        await expect(page.getByTestId('progress-cloud')).toBeHidden();
        await expect(page.getByTestId('viewer-div')).toHaveScreenshot(
            'ChannelMap-PlaybackStopped.png',
        );

        await mapMode.click();
        await expect(labels(page)).toHaveCount(0);
        await expect(play).toBeEnabled();
        await expect(channel).toHaveText('1');
        await expect
            .poll(() => renderedPixelRgb(page, 8, 8))
            .toEqual([255, 255, 255, 255]);
        await play.click();
        await expect(channel).not.toHaveText('1');
        await play.click();
    });

    test('Renders label styling and keeps the selected channel in the spectral profile', async ({
        page,
    }) => {
        const carta = await openMap(page);
        await page.evaluate(async () => {
            await (window as any).app.activeFrame.regionSet.addRegionAsync(0, [
                { x: 8, y: 8 },
            ]);
        });
        await expect(startChannel(page)).toHaveValue('0');
        await toggle(page, 'Show channel string');
        await toggle(page, 'Show frequency string');
        await toggle(page, 'Show velocity string');
        await setNumber(startChannel(page), 1);
        await expect(labels(page)).toHaveCount(4);
        await expect(labels(page).first()).toContainText('1');
        await expect(labels(page).first()).toContainText('MHz');
        await expect(labels(page).first()).toContainText('km/s');

        await field(page, 'Show frequency string')
            .getByText('Show unit')
            .click();
        await field(page, 'Show velocity string')
            .getByText('Show unit')
            .click();
        await expect(labels(page).first()).not.toContainText('MHz');
        await expect(labels(page).first()).not.toContainText('km/s');

        await setNumber(
            widget(page).getByRole('spinbutton', { name: 'Font size' }),
            18,
        );
        await expect(labels(page).first()).toHaveCSS('font-size', '18px');
        await spinButtons(page, 'Font').first().click();
        await expect(labels(page).first()).toHaveCSS('font-size', '19px');
        await spinButtons(page, 'Font').last().click();
        await expect(labels(page).first()).toHaveCSS('font-size', '18px');
        await field(page, 'Font').locator('button').first().click();
        await page.locator('.fontselect [role="menuitem"]').nth(1).click();
        await expect
            .poll(() =>
                page.evaluate(() => (window as any).app.channelMapStore.font),
            )
            .toBe(1);
        await toggle(page, 'Custom color');
        await expect(field(page, 'Color').last()).toBeVisible();
        await field(page, 'Color').last().locator('button.colorselect').click();
        await page.locator('.colorselect [role="menuitem"]').nth(1).click();
        await expect
            .poll(() =>
                page.evaluate(() => (window as any).app.channelMapStore.color),
            )
            .not.toBe('auto-light_gray');
        await field(page, 'Color').last().locator('button.colorselect').click();
        await page.locator('.colorselect .custom-color button').click();
        await expect(page.locator('.color-picker-popup')).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(labels(page).first()).toHaveCSS(
            'border-color',
            'rgb(255, 0, 0)',
        );

        await carta.closeWidget('channel-map-control');
        await page.mouse.move(0, 0);
        const rgb = await page
            .locator('#raster-canvas')
            .first()
            .evaluate((source: HTMLCanvasElement) => {
                const copy = document.createElement('canvas');
                copy.width = source.width;
                copy.height = source.height;
                const context = copy.getContext('2d')!;
                context.drawImage(source, 0, 0);
                return [0.25, 0.75].map((x) =>
                    Array.from(
                        context.getImageData(
                            Math.floor(copy.width * x),
                            Math.floor(copy.height * 0.25),
                            1,
                            1,
                        ).data,
                    ),
                );
            });
        for (const [sample, ranges] of [
            [
                rgb[0],
                [
                    [225, 255],
                    [150, 200],
                    [0, 60],
                    [255, 255],
                ],
            ],
            [
                rgb[1],
                [
                    [225, 255],
                    [220, 255],
                    [120, 190],
                    [255, 255],
                ],
            ],
        ] as const) {
            sample.forEach((value, channel) => {
                expect(value).toBeGreaterThanOrEqual(ranges[channel][0]);
                expect(value).toBeLessThanOrEqual(ranges[channel][1]);
            });
        }
        await expect(page.getByTestId('viewer-div')).toHaveScreenshot(
            'ChannelMap-Configured.png',
        );

        await labels(page).nth(2).click({ force: true });
        await expect
            .poll(() =>
                page.evaluate(() => (window as any).app.activeFrame.channel),
            )
            .toBe(3);
        await expect(labels(page).nth(2)).toHaveCSS(
            'border-color',
            'rgb(255, 0, 0)',
        );
        await page.locator('#SpectralProfilerButton').click();
        await page
            .getByTestId('spectral-profiler-0-content')
            .getByTestId('spectral-profiler-region-dropdown')
            .click();
        await page
            .getByTestId('spectral-profiler-region-dropdown-region-1')
            .click();
        await page.keyboard.press('Escape');
        await expect
            .poll(() =>
                page.evaluate(() => {
                    const app = (window as any).app;
                    const profile = app.spectralProfiles
                        .get(app.activeFrame.frameInfo.fileId)
                        ?.get(1);
                    return Array.from(profile?.profiles?.values() ?? []).some(
                        (series: any) =>
                            Array.from(series.values()).some(
                                (curve: any) => curve.values?.length === 5,
                            ),
                    );
                }),
            )
            .toBe(true);
        const profile = page.locator(
            '.floating-content > .spectral-profiler-widget .line-plot-component',
        );
        await expect(profile).toBeVisible();
        const values = await page.evaluate(() => {
            const app = (window as any).app;
            const profile = app.spectralProfiles
                .get(app.activeFrame.frameInfo.fileId)
                ?.get(1);
            return Array.from(profile?.profiles?.values() ?? []).flatMap(
                (series: any) =>
                    Array.from(series.values()).flatMap((curve: any) =>
                        Array.from(curve.values ?? []),
                    ),
            );
        });
        expect(values).toEqual([1.5, 3, 6, 12, 24]);
        await expect(profile).toHaveScreenshot(
            'ChannelMap-SpectralProfile.png',
        );

        await page.getByTestId('image-view-header-channel-map-button').click();
        await expect(labels(page)).toHaveCount(0);
        await carta.closeWidget('spectral-profiler');
        await page.mouse.move(0, 0);
        await expect(page.getByTestId('viewer-div')).toHaveScreenshot(
            'ChannelMap-Disabled.png',
        );
    });

    test('Switches the displayed image and handles a single-channel cube', async ({
        page,
    }) => {
        const carta = new PlaywrightDevPage(page);
        await carta.goto();
        await carta.loadImage('cube.fits');
        await carta.loadImage('single.fits', true);
        await carta.selectMenuItem('Widgets', 'Channel Map Control');
        await toggle(page, 'Enable channel map mode');
        const image = widget(page).getByTestId('image-dropdown');
        await expect(image.locator('option')).toHaveCount(2);
        await image.selectOption({ label: '0: cube.fits' });
        await expect(labels(page)).toHaveCount(4);
        await image.selectOption({ label: '1: single.fits' });
        await expect(page.getByTestId('image-view-header-title')).toContainText(
            'single.fits',
        );
        await expect(labels(page)).toHaveCount(0);
        await expect(
            field(page, 'Start channel').getByRole('slider'),
        ).toBeDisabled();
        await expect(startChannel(page)).toHaveValue('0');
        await setNumber(startChannel(page), 99);
        await expect
            .poll(() =>
                page.evaluate(
                    () => (window as any).app.channelMapStore.startChannel,
                ),
            )
            .toBe(0);
        await setNumber(startChannel(page), 0);
        await image.selectOption({ label: '0: cube.fits' });
        await expect(labels(page)).toHaveCount(4);
        await carta.closeWidget('channel-map-control');
        await page.locator('.root-menu').hover();
        await expect(page.locator('#raster-canvas').first()).toHaveScreenshot(
            'ChannelMap-SourceRestored.png',
        );
    });

    test('Renders each color blending layer in every panel', async ({
        page,
    }) => {
        const carta = new PlaywrightDevPage(page);
        await carta.goto();
        await carta.loadImage('cube.fits');
        // stokes.Q.fits has the cube's grid and twice its values.
        await carta.loadImage('stokes.Q.fits', true);
        await page.evaluate(() => {
            const app = (window as any).app;
            app.frames[1].setSpatialReference(app.frames[0]);
            app.frames[1].setSpectralReference(app.frames[0]);
            app.preferenceStore.preferences.set('pixelGridVisible', false);
            // Red for the cube, green for twice the cube, on matching scales.
            [
                ['#ff0000', 16],
                ['#00ff00', 32],
            ].forEach(([hex, max], index) => {
                const config = app.frames[index].renderConfig;
                config.setColorMap('custom');
                config.setCustomHexStart('#000000');
                config.setCustomHexEnd(hex);
                config.setScaling(0);
                config.setCustomScale(0, max);
            });
        });
        await carta.selectMenuItem('File', 'Multi-Color Blending');
        await expect(page.getByTestId('image-view-header-title')).toContainText(
            'Color Blending 1',
        );
        await carta.selectMenuItem('Widgets', 'Channel Map Control');
        await toggle(page, 'Enable channel map mode');
        await expect(page.getByTestId('viewer-div')).not.toContainText(
            'Not supported',
        );
        await expect(labels(page)).toHaveCount(4);
        await toggle(page, 'Show channel string');
        await expect(labels(page)).toHaveText(['0', '1', '2', '3']);
        await carta.closeWidget('channel-map-control');
        await page.mouse.move(0, 0);

        // Both layers add up in each panel, in the panel's own channel.
        const brighter = (a: number[], b: number[]) =>
            a[0] > b[0] && a[1] > b[1];
        await expect
            .poll(async () => {
                const pixels = await panelPixels(page);
                return (
                    pixels.every(
                        ([r, g, b, a]) =>
                            r > 0 &&
                            Math.abs(r - g) <= 2 &&
                            b === 0 &&
                            a === 255,
                    ) &&
                    brighter(pixels[1], pixels[0]) &&
                    brighter(pixels[2], pixels[1]) &&
                    brighter(pixels[3], pixels[2])
                );
            })
            .toBe(true);
        const blended = await panelPixels(page);
        await expect(page.getByTestId('viewer-div')).toHaveScreenshot(
            'ChannelMap-ColorBlending.png',
        );

        // Hiding the green layer leaves only the red layer.
        await page.evaluate(() =>
            (window as any).app.frames[1].renderConfig.setVisible(false),
        );
        await expect
            .poll(() => panelPixels(page))
            .toEqual(blended.map(([r]) => [r, 0, 0, 255]));
    });
});
