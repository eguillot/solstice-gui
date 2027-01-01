import { expect, test, type Locator, type Page } from '@playwright/test';
import { change, countDraws, settled, viewOf } from './view';

// Phones and tablets (docs/ROADMAP.md): focus modes, nothing covering the 3D view.

const isPhone = (page: Page) => size(page).width < 700;

function size(page: Page) {
  const s = page.viewportSize();
  if (!s) throw new Error('no viewport size');
  return s;
}

async function box(locator: Locator) {
  const b = await locator.boundingBox();
  if (!b) throw new Error('element not rendered');
  return b;
}

test('loads the example by touch and gives the 3D view most of the screen', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto('/');
  await page.getByRole('combobox', { name: 'Load example' }).selectOption('heliostat-field');
  await expect(page.locator('.sg-tree__label', { hasText: 'control_room' })).toBeAttached();

  const viewport = size(page);
  const canvas = page.locator('canvas');
  if (isPhone(page)) {
    // Compact: the 3D view alone, diagnostics folded to one line, options folded to a button.
    await expect(page.locator('.sg-panel--left')).toBeHidden();
    await expect
      .poll(async () => (await box(canvas)).height)
      .toBeGreaterThan(0.8 * viewport.height);
    await expect.poll(async () => (await box(canvas)).width).toBe(viewport.width);
    await expect(page.locator('.sg-diag').first()).toBeHidden();
    await expect(page.getByLabel('Tint back faces')).toBeHidden();
    await page.getByLabel('View options').tap();
    await expect(page.getByLabel('Tint back faces')).toBeVisible();
  } else {
    // Tablet: tree and properties beside the 3D view.
    await expect(page.locator('.sg-panel--left')).toBeVisible();
    await expect.poll(async () => (await box(canvas)).width).toBeGreaterThan(0.6 * viewport.width);
  }
  expect(errors).toEqual([]);
});

test('switches between the text panes and the 3D view', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('combobox', { name: 'Load example' }).selectOption('heliostat-field');
  await page.getByRole('button', { name: 'Text' }).tap();
  await expect(page.locator('canvas')).toBeHidden();
  await page.locator('.sg-tree__label', { hasText: 'control_room' }).tap();
  await expect(page.locator('.sg-props__source')).toContainText('name: control_room');

  await page.getByRole('button', { name: '3D' }).tap();
  await expect(page.locator('.sg-panel--left')).toBeHidden();
  await expect
    .poll(async () => (await box(page.locator('canvas'))).height)
    .toBeGreaterThan(0.8 * size(page).height);
  // On a phone there is no room for "Both".
  await expect(page.getByRole('button', { name: 'Both' })).toHaveCount(isPhone(page) ? 0 : 1);
});

test('controls are large enough for fingers', async ({ page }) => {
  await page.goto('/');
  for (const control of [
    page.getByRole('button', { name: 'Text' }),
    page.getByRole('button', { name: '3D' }),
    page.getByRole('combobox', { name: 'Load example' }),
    page.getByRole('combobox', { name: 'Theme' }),
  ]) {
    const b = await box(control);
    expect(b.height).toBeGreaterThanOrEqual(44);
  }
  // Fields: 16 px text as well, or iOS zooms in on them.
  await page.getByRole('combobox', { name: 'Load example' }).selectOption('heliostat-field');
  await page.getByRole('button', { name: 'Text' }).click();
  const find = page.getByRole('searchbox', { name: 'Find by name' });
  await find.fill('reflector');
  await find.press('Enter');
  // A line scrolled to from below stops under the field, not behind it.
  await page.getByRole('button', { name: '*concrete' }).first().click();
  const bar = await box(page.locator('.sg-tree-find'));
  const line = page.locator('.sg-tree__label--selected');
  await expect(line).toContainText('concrete');
  expect((await box(line)).y).toBeGreaterThanOrEqual(bar.y + bar.height);
  for (const field of [find, page.getByRole('textbox', { name: 'name' }).first()]) {
    expect((await box(field)).height).toBeGreaterThanOrEqual(44);
    const size = await field.evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
    expect(size).toBeGreaterThanOrEqual(16);
  }
});

test('the words of the view options stay beside their boxes, in a host with tall inputs', async ({
  page,
}) => {
  await page.goto('/');
  await page.addStyleTag({ content: '@media (pointer: coarse) { input { min-height: 40px; } }' });
  const option = page.locator('.sg-viewport__overlay label', { hasText: 'Tint back faces' });
  if (isPhone(page)) await page.getByLabel('View options').tap();
  await expect(option).toBeVisible();
  const gap = await option.evaluate((label) => {
    const middle = (r: DOMRect) => r.top + r.height / 2;
    const words = document.createRange();
    words.selectNodeContents(label.lastChild ?? label);
    const box = label.querySelector('input');
    return box ? middle(words.getBoundingClientRect()) - middle(box.getBoundingClientRect()) : NaN;
  });
  expect(Math.abs(gap)).toBeLessThan(4);
});

test('on its side, the view has its controls in the bar, and only the joystick over it', async ({
  page,
}) => {
  test.skip(!isPhone(page), 'a phone on its side');
  await page.setViewportSize({ width: 750, height: 330 });
  await page.goto('/');
  await page.getByRole('combobox', { name: 'Load example' }).selectOption('heliostat-field');
  const gear = page.getByLabel('View options');
  const home = page.getByRole('button', { name: 'Home view' });
  const menu = page.getByRole('combobox', { name: 'Navigation' });
  const bottom = async () => {
    const { y, height } = await box(page.locator('.sg-viewport'));
    return y + height;
  };
  for (const control of [home, menu, gear]) {
    const { y, width, height } = await box(control);
    expect(y).toBeGreaterThanOrEqual(await bottom());
    expect(Math.min(width, height)).toBeGreaterThanOrEqual(44);
  }
  // They stay where they are when the diagnostics open.
  const before = await box(home);
  const diagnostics = page.locator('.sg-diagnostics__summary');
  await diagnostics.tap();
  await expect(page.locator('.sg-diag').first()).toBeVisible();
  expect(await box(home)).toEqual(before);
  await diagnostics.tap();

  await gear.tap();
  const options = await box(page.locator('.sg-viewport__overlay'));
  const view = await box(page.locator('.sg-viewport'));
  expect(options.y + options.height).toBeLessThanOrEqual(view.y + view.height);

  for (const name of ['Up', 'Down'])
    await page.getByRole('button', { name, exact: true }).tap({ trial: true });
  await page.locator('.sg-fly-pad__stick').tap({ trial: true });

  await page.getByLabel('Follow typing').tap({ trial: true }); // the last one: scrolled to
  await gear.tap(); // still there to close them
  await expect(page.getByLabel('Tint back faces')).toBeHidden();

  await menu.selectOption('orbit');
  await expect(page.locator('.sg-fly-pad')).toHaveCount(0);
  await page.getByRole('button', { name: 'Text' }).tap();
  await expect(home).toBeHidden(); // no view, no controls
  await page.getByRole('button', { name: '3D' }).tap();
  // Upright again: over the view, the choice kept.
  await page.setViewportSize({ width: 402, height: 680 });
  await expect(page.locator('.sg-viewport__nav').getByLabel('Home view')).toBeVisible();
  await expect(menu).toHaveValue('orbit');
});

test('one finger looks around, two fingers move, and so does the joystick', async ({ page }) => {
  const draws = await countDraws(page);
  await page.goto('/');
  await page.getByRole('combobox', { name: 'Load example' }).selectOption('heliostat-field');
  await settled(page, draws);
  const area = await box(page.locator('canvas'));
  const [x, y] = [area.x + area.width / 2, area.y + area.height * 0.6];
  const touch = await page.context().newCDPSession(page);
  /** Fingers that go in steps from a place to another. */
  const drag = async (...fingers: { from: [number, number]; to: [number, number] }[]) => {
    const at = (share: number) =>
      fingers.map(({ from, to }, id) => ({
        id,
        x: from[0] + share * (to[0] - from[0]),
        y: from[1] + share * (to[1] - from[1]),
      }));
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(0) });
    for (const share of [0.25, 0.5, 0.75, 1])
      await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(share) });
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await settled(page, draws);
  };

  const first = await viewOf(page);
  await drag({ from: [x, y], to: [x + 80, y] });
  const looked = await viewOf(page);
  expect(change(first, looked)).toBeGreaterThan(30);
  await drag({ from: [x - 20, y], to: [x - 80, y] }, { from: [x + 20, y], to: [x + 80, y] });
  expect(change(looked, await viewOf(page))).toBeGreaterThan(30);
  // The page itself has neither scrolled nor zoomed.
  expect(await page.evaluate('[scrollX, scrollY, visualViewport.scale]')).toEqual([0, 0, 1]);

  const home = page.getByRole('button', { name: 'Home view' });
  for (const control of [home, page.getByRole('combobox', { name: 'Navigation' })]) {
    const { width, height } = await box(control);
    expect(Math.min(width, height)).toBeGreaterThanOrEqual(44);
  }
  await home.tap();
  await settled(page, draws);
  expect(change(first, await viewOf(page))).toBeLessThan(10);

  // The view options do not cover them.
  if (isPhone(page)) await page.getByLabel('View options').tap();
  await expect(page.getByLabel('Tint back faces')).toBeVisible();
  await page.getByRole('combobox', { name: 'Navigation' }).tap({ trial: true });
  await home.tap({ trial: true });
  if (isPhone(page)) await page.getByLabel('View options').tap();

  // The joystick is there on a touch screen: a thumb moves while a finger looks around.
  const stick = await box(page.locator('.sg-fly-pad__stick'));
  const middle = { x: stick.x + stick.width / 2, y: stick.y + stick.height / 2 };
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', ...points: [number, number][]) =>
    touch.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: points.map(([x, y], id) => ({ id, x, y })),
    });
  await send('touchStart', [middle.x, middle.y]);
  await send('touchMove', [middle.x, middle.y - 50]);
  const flying = await draws();
  await expect.poll(draws).toBeGreaterThan(flying);
  await send('touchStart', [middle.x, middle.y - 50], [x, y]);
  await send('touchMove', [middle.x, middle.y - 50], [x + 40, y]);
  await send('touchEnd');
  await settled(page, draws); // it stops once released
  expect(change(first, await viewOf(page))).toBeGreaterThan(30);

  await page.getByRole('combobox', { name: 'Navigation' }).selectOption('orbit');
  await expect(page.locator('.sg-fly-pad')).toHaveCount(0);
});
