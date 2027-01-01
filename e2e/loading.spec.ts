import { expect, test, type Page } from '@playwright/test';

// The waiting wheel (issue #119): the chunk of an example held on the network.

/** Opacity of the wheel, null when it is not on the page. */
const opacity = (page: Page) =>
  page.evaluate(() => {
    const box = document.querySelector('.sg-loading__box');
    return box && Number(getComputedStyle(box).opacity);
  });

test('a waiting wheel shows after 1 second, until the scene is there', async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(/heliostat-field.*\.js/, async (route) => {
    await held;
    await route.continue();
  });
  await page.goto('/');
  await expect(page.locator('canvas')).toBeVisible();
  await expect.poll(() => opacity(page)).toBe(null);

  await page.getByRole('combobox', { name: 'Load example' }).selectOption('heliostat-field');
  await expect.poll(() => opacity(page), { intervals: [20] }).toBe(0); // there, not seen yet
  await expect.poll(() => opacity(page)).toBe(1);
  await expect(page.getByRole('status')).toHaveText('Loading…');
  // It does not catch the clicks.
  await page.getByRole('combobox', { name: 'Navigation' }).click({ trial: true });

  release();
  await expect(page.locator('.sg-tree__label', { hasText: 'control_room' })).toBeVisible();
  await expect.poll(() => opacity(page)).toBe(null);
});

test('the wheel keeps turning while the page is blocked', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('canvas')).toBeVisible();
  const cdp = await page.context().newCDPSession(page);
  const images: number[] = [];
  cdp.on('Page.screencastFrame', ({ metadata, sessionId }) => {
    images.push(metadata.timestamp ?? 0);
    // The last images may come while the page closes: nobody waits for their answer.
    cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
  });
  // Longer to read, for a computer of any speed.
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 10 });
  await page.evaluate(() => {
    const w = window as unknown as { blocked: [number, number] };
    w.blocked = [0, 0];
    new PerformanceObserver((list) => {
      for (const { startTime, duration } of list.getEntries())
        if (duration > w.blocked[1] - w.blocked[0]) w.blocked = [startTime, startTime + duration];
    }).observe({ entryTypes: ['longtask'] });
  });
  await page.getByRole('combobox', { name: 'Load example' }).selectOption('odeillo');
  await expect(page.locator('.sg-tree__label', { hasText: 'focus_building' })).toBeVisible({
    timeout: 60_000,
  });
  await expect.poll(() => opacity(page), { timeout: 30_000 }).toBe(null);
  await cdp.send('Page.stopScreencast');
  const [from, to] = await page.evaluate(() =>
    (window as unknown as { blocked: [number, number] }).blocked.map(
      (t) => (t + performance.timeOrigin) / 1000,
    ),
  );
  const seen = images.filter((t) => t > (from ?? 0) + 1.2 && t < (to ?? 0));
  expect(seen.length).toBeGreaterThan(10);
});
