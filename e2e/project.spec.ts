import { resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { change, countDraws, settled, viewOf } from './view';

const PROJECT = resolve('tests/fixtures/project');
const problems = (page: Page) => page.locator('.sg-diag--error, .sg-diag--warning');
const node = (page: Page, text: string) =>
  page.locator('.sg-tree__label', { hasText: text }).first();

/** Drop files or folders of the disk on the middle of the page, as a user does. */
async function drop(page: Page, paths: string[]): Promise<void> {
  await expect(page.locator('canvas')).toBeVisible();
  const cdp = await page.context().newCDPSession(page);
  const data = { items: [], files: paths, dragOperationsMask: 1 };
  await page.evaluate(() => {
    delete document.documentElement.dataset.dropped;
    window.addEventListener('drop', () => (document.documentElement.dataset.dropped = ''), {
      capture: true,
      once: true,
    });
  });
  // While the 3D view settles, what is under the pointer changes, and Chromium
  // turns the drop into a "dragleave" the app cannot act on: do it again.
  await expect(async () => {
    for (const type of ['dragEnter', 'dragOver', 'drop'] as const)
      await cdp.send('Input.dispatchDragEvent', { type, x: 400, y: 400, data });
    await expect(page.locator('html[data-dropped]')).toBeAttached({ timeout: 1000 });
  }).toPass();
}

test('opens a dropped folder: the scene, its STL and its normal map', async ({ page }) => {
  await page.goto('/');
  await drop(page, [PROJECT]);
  await expect(node(page, 'wedge')).toBeVisible();
  await expect(page.locator('.sg-toolbar__file')).toContainText('project/plant.yaml');
  await expect(problems(page)).toHaveCount(0);

  // Solstice would run from the scene's folder.
  await expect(page.locator('.sg-toolbar__run select')).toHaveValue('project');
});

test('adds the missing files to a scene opened alone', async ({ page }) => {
  await page.goto('/');
  await drop(page, [`${PROJECT}/meshes`]);
  await expect(page.getByRole('alert')).toContainText('No .yaml scene');

  await drop(page, [`${PROJECT}/plant.yaml`]);
  await expect(problems(page)).toHaveCount(2);
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(problems(page).nth(0)).toContainText('STL not found: "meshes/wedge.stl"');
  await expect(problems(page).nth(1)).toContainText('PPM not found: "maps/flat.ppm"');

  await drop(page, [`${PROJECT}/meshes`, `${PROJECT}/maps`]);
  await expect(problems(page)).toHaveCount(0);
  await expect(node(page, 'wedge')).toBeVisible();
});

test('opens a folder with its button', async ({ page }) => {
  await page.goto('/');
  await page.locator('input[webkitdirectory]').setInputFiles(PROJECT);
  await expect(node(page, 'wedge')).toBeVisible();
  await expect(problems(page)).toHaveCount(0);
});

// ADR 0008. The browser's own private folder stands for the one a user picks: the same API,
// without the system dialog.
test.describe('a picked folder', () => {
  const SCENE = '- sun: {dni: 1000}   # noon\n- entity: {name: tower}\n';

  /** Write `text` to `plant/scene.yaml`, as another program would. */
  const write = (page: Page, text: string) =>
    page.evaluate(async (contents) => {
      const root = await navigator.storage.getDirectory();
      const plant = await root.getDirectoryHandle('plant', { create: true });
      const file = await plant.getFileHandle('scene.yaml', { create: true });
      const out = await file.createWritable();
      await out.write(contents);
      await out.close();
    }, text);
  const read = (page: Page) =>
    page.evaluate(async () => {
      const root = await navigator.storage.getDirectory();
      const plant = await root.getDirectoryHandle('plant');
      return (await (await plant.getFileHandle('scene.yaml')).getFile()).text();
    });

  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      Object.assign(window, {
        showDirectoryPicker: async () =>
          (await navigator.storage.getDirectory()).getDirectoryHandle('plant'),
      });
    });
    await page.goto('/');
    await write(page, SCENE);
    await page.getByRole('button', { name: 'Open folder…' }).click();
    await expect(node(page, 'tower')).toBeVisible();
  });

  const rename = async (page: Page, from: string, to: string) => {
    await node(page, from).click();
    await page.getByLabel('name', { exact: true }).fill(to);
  };
  const save = (page: Page) => page.getByRole('button', { name: 'Save', exact: true });

  test('saves the edits to the file, with the button and Ctrl+S', async ({ page }) => {
    await expect(save(page)).toBeDisabled();
    await rename(page, 'tower', 'mast');
    await save(page).click();
    await expect(save(page)).toBeDisabled();
    expect(await read(page)).toBe(SCENE.replace('tower', 'mast'));

    await rename(page, 'mast', 'pole');
    await page.keyboard.press('ControlOrMeta+s'); // from the field
    await expect(save(page)).toBeDisabled();
    expect(await read(page)).toBe(SCENE.replace('tower', 'pole'));
  });

  test('asks before overwriting a file changed by another program', async ({ page }) => {
    const theirs = SCENE.replace('1000', '800');
    await rename(page, 'tower', 'mast');
    await write(page, theirs);

    const asked: string[] = [];
    let accept = false;
    page.on('dialog', (d) => {
      asked.push(d.message());
      void (accept ? d.accept() : d.dismiss());
    });
    await save(page).click();
    await expect.poll(() => asked.length).toBe(1);
    expect(asked[0]).toContain('scene.yaml changed on the disk');
    expect(await read(page)).toBe(theirs);
    await expect(save(page)).toBeEnabled();

    // Reload asks too, then takes the version of the disk.
    accept = true;
    await page.getByRole('button', { name: 'Reload', exact: true }).click();
    await expect(node(page, 'tower')).toBeVisible();
    expect(asked).toHaveLength(2);
    await expect(save(page)).toBeDisabled();
  });

  // Review #79: the browser got the key, and nothing was saved.
  test('saves with Ctrl+S after a click in the 3D view', async ({ page }) => {
    await rename(page, 'tower', 'mast');
    await page.locator('canvas').click({ position: { x: 20, y: 300 } });
    await page.keyboard.press('ControlOrMeta+s');
    await expect(save(page)).toBeDisabled();
    expect(await read(page)).toBe(SCENE.replace('tower', 'mast'));
    // Undo as well, from there.
    await page.keyboard.press('ControlOrMeta+z');
    await expect(node(page, 'tower')).toBeVisible();
  });

  // Asked by the owner: an example has no file, and nothing said why Save was not there.
  test('says why an example cannot be saved', async ({ page }) => {
    await page.getByRole('combobox', { name: 'Load example' }).selectOption('heliostat-field');
    await expect(node(page, 'control_room')).toBeVisible();
    await node(page, 'control_room').click();
    await page.getByLabel('name', { exact: true }).fill('office');
    await expect(node(page, 'office')).toBeVisible();
    await expect(save(page)).toBeDisabled();
    await expect(save(page)).toHaveAttribute('title', /not opened from a folder/);
    await expect(page.getByRole('button', { name: 'Reload', exact: true })).toHaveCount(0);
  });
});

// Review #79: regenerating an STL and reloading is when one wants to keep the view.
test('keeps the camera when the folder is read again', async ({ page }) => {
  const draws = await countDraws(page);
  await page.addInitScript(() => {
    Object.assign(window, {
      showDirectoryPicker: async () =>
        (await navigator.storage.getDirectory()).getDirectoryHandle('plant'),
    });
  });
  await page.goto('/');
  await page.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    const plant = await root.getDirectoryHandle('plant', { create: true });
    const put = async (name: string, text: string) => {
      const out = await (await plant.getFileHandle(name, { create: true })).createWritable();
      await out.write(text);
      await out.close();
    };
    const facet = 'facet\nvertex 0 0 0\nvertex 4 0 0\nvertex 0 4 0\nendfacet\n';
    await put('t.stl', `solid t\n${facet}endsolid t\n`);
    await put(
      'scene.yaml',
      '- sun: {dni: 1}\n- entity: {name: tower, primary: 0, geometry: ' +
        '[{stl: {path: t.stl}, material: {matte: {reflectivity: 1}}}]}\n',
    );
  });
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(node(page, 'tower')).toBeVisible();
  await settled(page, draws);
  await page.locator('canvas').hover();
  for (let i = 0; i < 4; i++) await page.mouse.wheel(0, -240);
  await settled(page, draws);
  const zoomed = await viewOf(page);
  const before = await draws();
  await page.getByRole('button', { name: 'Reload', exact: true }).click();
  await expect.poll(draws).toBeGreaterThan(before);
  await settled(page, draws);
  expect(change(zoomed, await viewOf(page))).toBeLessThan(10);
});
