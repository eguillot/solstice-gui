import { expect, test } from '@playwright/test';

// Issue #122: a browser without WebGL shows everything but the 3D view.
test.use({ launchOptions: { args: ['--disable-3d-apis'] } });

test('without WebGL, the editor works and says why there is no 3D view', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto('/');
  const note = page.locator('.sg-viewport').getByRole('alert');
  await expect(note).toContainText('does not offer WebGL 2');

  await page.getByRole('combobox', { name: 'Load example' }).selectOption('heliostat-field');
  await page.locator('.sg-tree__label', { hasText: 'control_room' }).click();
  const name = page.getByRole('textbox', { name: 'name' });
  await name.fill('office');
  await name.press('Enter');
  await expect(page.locator('.sg-tree__label', { hasText: 'office' })).toBeVisible();
  await page.getByRole('tab', { name: 'YAML' }).click();
  await expect(page.locator('.cm-content')).toContainText('office');

  for (const [pane, shown] of [
    ['Text', false],
    ['3D', true],
  ] as const) {
    await page.getByRole('button', { name: pane, exact: true }).click();
    await expect(note).toBeVisible({ visible: shown });
  }
  // A phone.
  await page.setViewportSize({ width: 390, height: 660 });
  await expect(note).toBeInViewport({ ratio: 1 });
  expect(errors).toEqual([]);
});

test('without WebGL, a host page gets the editor too', async ({ page }) => {
  await page.goto('/');
  await page.setContent('<div id="host" style="height: 600px"></div>');
  await page.addStyleTag({ url: '/lib/solstice-gui.css' });
  await page.evaluate(async () => {
    const lib = '/lib/solstice-gui.js';
    const { mount } = (await import(lib)) as {
      mount: (e: Element | null, o: object) => { ready: Promise<void> };
    };
    const yaml = { path: 'a.yaml', text: '- entity: {name: tower}\n' };
    await mount(document.getElementById('host'), { yaml }).ready;
  });
  await expect(page.locator('.sg-tree__label', { hasText: 'tower' })).toBeVisible();
  await expect(page.locator('.sg-viewport').getByRole('alert')).toContainText('WebGL 2');
});
