// The Lab page's recording: it waits to be played, and it does play.
import { expect, test } from './support';

for (const theme of ['light', 'dark'] as const) {
  for (const width of [390, 1440]) {
    test(`the recording fits and waits, ${theme} at ${width}px`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: theme });
      await page.setViewportSize({ width, height: 900 });
      await page.goto('lab');
      const video = page.locator('video');
      await expect(video).toBeVisible();
      expect(await video.evaluate((v: HTMLVideoElement) => [v.controls, v.autoplay, v.paused, v.currentTime])).toEqual([
        true,
        false,
        true,
        0,
      ]);
      const box = (await video.boundingBox())!;
      expect(box.width).toBeLessThanOrEqual(width);
      expect(box.width / box.height).toBeCloseTo(4 / 3, 1);
      await expect(page.getByText(/^A real run on 2 January 2027, on Apple M4/)).toBeVisible();
    });
  }
}

test('the still and the video are there, and the video is under 5 MB', async ({ page, baseURL }) => {
  const still = await page.request.get(new URL('media/crash.jpg', baseURL).href);
  expect([still.status(), still.headers()['content-type']]).toEqual([200, 'image/jpeg']);
  const video = await page.request.get(new URL('media/crash.mp4', baseURL).href);
  expect([video.status(), video.headers()['content-type']]).toEqual([200, 'video/mp4']);
  expect((await video.body()).length).toBeLessThan(5_000_000);
});

test('the recording plays when asked', async ({ page, browserName }) => {
  await page.goto('lab');
  const video = page.locator('video');
  // Builds of Chromium and Firefox without licensed codecs cannot decode H.264 at all.
  const can = await video.evaluate((v: HTMLVideoElement) => v.canPlayType('video/mp4; codecs="avc1.64001f"'));
  test.skip(can === '', `this build of ${browserName} has no H.264 decoder`);
  await video.evaluate((v: HTMLVideoElement) => {
    v.muted = true;
    return v.play();
  });
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(0.5);
  expect(await video.evaluate((v: HTMLVideoElement) => [Math.round(v.duration), v.videoWidth, v.videoHeight])).toEqual([
    22, 1280, 960,
  ]);
});
