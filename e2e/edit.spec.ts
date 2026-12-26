import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

// M3 / ADR 0007: the YAML pane edits the text through the store's history.

const EXAMPLE = readFileSync('examples/heliostat-field.yaml', 'utf8');

test('types in the YAML pane, updates the scene, undoes and exports', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

  await page.goto('/');
  await page.getByRole('combobox', { name: 'Load example' }).selectOption('heliostat-field');
  const tree = page.locator('.sg-tree');
  await expect(tree.locator('.sg-tree__label', { hasText: 'control_room' })).toBeVisible();

  await page.getByRole('tab', { name: 'YAML' }).click();
  const editor = page.getByRole('textbox', { name: 'YAML source' });
  await expect(editor).toContainText('heliostat');

  // Selecting in the tree moves the cursor to the node (line 84: `- entity:`).
  await tree.locator('.sg-tree__label', { hasText: 'control_room' }).click();
  await expect(page.locator('.cm-lineNumbers .cm-activeLineGutter')).toHaveText('84');

  // Rename the entity by typing: the tree follows, the file is marked edited.
  await editor.focus();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('End');
  await page.keyboard.type('_2');
  await expect(tree.locator('.sg-tree__label', { hasText: 'control_room_2' })).toBeVisible();
  await expect(page.locator('.sg-toolbar__edited')).toBeVisible();
  // Still the selected node after the edit.
  await expect(tree.locator('.sg-tree__label--selected')).toHaveText(/control_room_2/);

  // Undo from the toolbar: one step for the word typed.
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(tree.locator('.sg-tree__label', { hasText: 'control_room_2' })).toHaveCount(0);
  await expect(editor).toContainText('name: control_room');
  await expect(page.locator('.sg-toolbar__edited')).toHaveCount(0);

  // Redo with the keyboard, then export: exactly the original plus the edit.
  await editor.focus();
  // Shift+Z: what a browser sends for Ctrl+Shift+Z.
  await page.keyboard.press('ControlOrMeta+Shift+Z');
  await expect(tree.locator('.sg-tree__label', { hasText: 'control_room_2' })).toBeVisible();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Export' }).click(),
  ]);
  const path = await download.path();
  expect(readFileSync(path, 'utf8')).toBe(
    EXAMPLE.replace('name: control_room', 'name: control_room_2'),
  );
  // The export counts as a save.
  await expect(page.locator('.sg-toolbar__edited')).toHaveCount(0);

  // Opening other files asks before dropping an unsaved edit.
  await page.locator('.cm-line', { hasText: 'name: control_room_2' }).click();
  await page.keyboard.press('End');
  await page.keyboard.type('3');
  await expect(page.locator('.sg-toolbar__edited')).toBeVisible();
  page.once('dialog', (d) => void d.dismiss());
  await page.getByRole('combobox', { name: 'Load example' }).selectOption('heliostat-field');
  await expect(tree.locator('.sg-tree__label', { hasText: 'control_room_23' })).toBeVisible();

  expect(errors).toEqual([]);
});

test('a syntax error typed in the pane is marked in place and undone', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('combobox', { name: 'Load example' }).selectOption('heliostat-field');
  await page.getByRole('tab', { name: 'YAML' }).click();
  const editor = page.getByRole('textbox', { name: 'YAML source' });
  await editor.focus();
  await page.keyboard.press('ControlOrMeta+Home');
  await page.keyboard.type('{{{');
  await expect(page.locator('.sg-diag--error').first()).toBeVisible();
  await expect(page.locator('.cm-lint-marker-error').first()).toBeVisible();
  await page.keyboard.press('ControlOrMeta+z');
  await expect(page.locator('.sg-diag--error')).toHaveCount(0);
});

// PR #20 review: typing a new top-level item renumbers the usage paths; the
// cursor must not jump to the selected node while typing.
for (const where of ['start', 'end'] as const) {
  test(`types a new entity char by char at the ${where} of the file`, async ({ page }) => {
    await page.goto('/');
    await page.getByRole('combobox', { name: 'Load example' }).selectOption('heliostat-field');
    const tree = page.locator('.sg-tree');
    await tree.locator('.sg-tree__label', { hasText: 'control_room' }).click();
    await page.getByRole('tab', { name: 'YAML' }).click();
    const editor = page.getByRole('textbox', { name: 'YAML source' });
    await expect(editor).toContainText('heliostat');
    await editor.focus();
    const line = '- entity: {name: q, primary: 0}';
    if (where === 'start') {
      await page.keyboard.press('ControlOrMeta+Home');
      await page.keyboard.type(`${line}\n`, { delay: 20 });
    } else {
      await page.keyboard.press('ControlOrMeta+End');
      await page.keyboard.type(`\n${line}`, { delay: 20 });
    }
    await expect(tree.locator('.sg-tree__label', { hasText: /^\W*q$/ })).toBeVisible();
    // The typed line is whole, where it was typed (CodeMirror renders the
    // lines in view, which include the cursor's).
    const lines = editor.locator('.cm-line');
    await expect(where === 'start' ? lines.first() : lines.last()).toHaveText(line);
  });
}

test('edits a CRLF file where the cursor is, and keeps its line breaks', async ({ page }) => {
  const crlf = EXAMPLE.replaceAll('\n', '\r\n');
  await page.goto('/');
  await page
    .locator('input[type=file]')
    .first()
    .setInputFiles({ name: 'crlf.yaml', mimeType: 'text/yaml', buffer: Buffer.from(crlf) });
  const label = (text: string) => page.locator('.sg-tree__label', { hasText: text });
  await page.getByRole('tab', { name: 'YAML' }).click();
  const editor = page.getByRole('textbox', { name: 'YAML source' });

  // Tree to cursor, then cursor to tree.
  await label('control_room').click();
  await expect(page.locator('.cm-lineNumbers .cm-activeLineGutter')).toHaveText('84');
  await label('H2').click();
  await expect(label('control_room')).not.toHaveClass(/--selected/);
  await label('control_room').click();
  await page.locator('.cm-line', { hasText: 'name: control_room' }).click();
  await expect(label('control_room')).toHaveClass(/--selected/);

  // Typed, with a line break, then pasted over several lines.
  await page.keyboard.press('End');
  await page.keyboard.type('_2 # a');
  await page.keyboard.press('Enter');
  await page.keyboard.type('# b');
  await expect(label('control_room_2')).toHaveClass(/--selected/);
  await editor.evaluate((el) => {
    const data = new DataTransfer();
    data.setData('text/plain', '\r\n    # c\n    # d');
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true }));
  });
  const exported = async () => {
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Export' }).click(),
    ]);
    return readFileSync(await download.path(), 'utf8');
  };
  expect(await exported()).toBe(
    crlf.replace('name: control_room', 'name: control_room_2 # a\r\n    # b\r\n    # c\r\n    # d'),
  );

  // Undone to the file as opened, in the text and in the pane.
  const undo = page.getByRole('button', { name: 'Undo' });
  while (await undo.isEnabled()) await undo.click();
  await expect(editor).not.toContainText('# d');
  expect(await exported()).toBe(crlf);

  // An error is marked at its place.
  await label('control_room').click();
  await editor.focus();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('name: twice');
  const marked = page.locator('.cm-line', { has: page.locator('.cm-lintRange-error') });
  await expect(marked.last()).toHaveText(/name: twice/);
});

test('typing in a large scene waits for a pause, and nothing typed is lost', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto('/');
  await page.getByRole('combobox', { name: 'Load example' }).selectOption('odeillo');
  const sun = page.locator('.sg-tree__label', { hasText: /^\W*sun/ });
  await expect(sun).toBeVisible({ timeout: 20_000 });
  await page.getByRole('tab', { name: 'YAML' }).click();
  const pane = page.locator('.cm-content');
  await expect(pane).toContainText('sun');
  const exported = async () => {
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export' }).click();
    const path = await (await download).path();
    return readFileSync(path, 'utf8');
  };
  const before = await exported();

  /** A first line: broken off before it is typed, as the editor indents what follows. */
  const typeFirst = async (text: string) => {
    await pane.click();
    await page.keyboard.press('Control+Home');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Control+Home');
    await page.keyboard.type(text);
  };

  // Exported at once after typing: the text is whole, and the scene read again.
  const added = '- material: &typed {virtual: }';
  await typeFirst(added);
  expect(await exported()).toBe(`${added}\n${before}`);
  await expect(page.locator('.sg-tree__label', { hasText: 'typed' })).toBeVisible();

  // Left alone, it is read after a pause; the cursor stays where it was.
  await typeFirst('- medium: &air {refractive_index: 1, extinction: 0}');
  await expect(page.locator('.sg-tree__label--selected')).toHaveText(/air/);
  await page.keyboard.type(' # after');
  const first = page.locator('.cm-line').first();
  await expect(first).toHaveText(/extinction: 0} # after$/);

  // Undone at once, then left by a click on the tree: the node meant is selected.
  await page.keyboard.press('Control+z');
  await expect(first).not.toContainText('# after');
  await typeFirst('- medium: &water {refractive_index: 1.3, extinction: 0}');
  await sun.click();
  await expect(page.locator('.sg-tree__label--selected')).toHaveText(/sun/);
  await expect(page.locator('.sg-tree__label', { hasText: 'water' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('typing in the forms of a large scene waits for a pause too', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto('/');
  await page.getByRole('combobox', { name: 'Load example' }).selectOption('odeillo');
  const label = (text: RegExp) => page.locator('.sg-tree__label', { hasText: text }).first();
  await expect(label(/^\W*sun/)).toBeVisible({ timeout: 20_000 });
  await label(/^\W*focus_building/).click();
  const props = page.locator('.sg-panel--right');
  const name = props.locator('input[aria-label="name"]').first();
  await name.press('End');
  await name.pressSequentially('_new');
  await expect(name).toHaveValue('focus_building_new');
  await expect(label(/focus_building_new/)).toBeVisible();

  // Typed, then at once another field, a step of it, and an undo of that step alone.
  await name.pressSequentially('er');
  const z = props.locator('input[aria-label="translation z"]').first();
  await z.focus();
  await expect(label(/focus_building_newer/)).toBeVisible();
  const start = await z.inputValue(); // unset
  await z.press('ArrowUp');
  await z.press('ArrowUp');
  await expect(z).toHaveValue(String(Number(start) + 2));
  await z.press('Control+z');
  await expect(z).toHaveValue(start);
  await expect(name).toHaveValue('focus_building_newer');

  // Typed, then at once a node of the tree.
  await z.fill('7');
  await label(/^\W*concrete/).click();
  await expect(page.locator('.sg-tree__label--selected')).toHaveText(/concrete/);
  await label(/focus_building_newer/).click();
  await expect(z).toHaveValue('7');
  expect(errors).toEqual([]);
});

test('the pause in typing can be turned off, and the choice is kept', async ({ page }) => {
  await page.goto('/');
  const follow = page.getByRole('combobox', { name: 'Follow typing' });
  await expect(follow).toHaveValue('auto');
  await follow.selectOption('always');
  await page.reload();
  await expect(follow).toHaveValue('always');
});
