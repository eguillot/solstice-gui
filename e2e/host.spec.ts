import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

// ADR 0006, docs/EMBEDDING.md: the library build (dist/lib, `npm run
// build:lib`) in a plain host page, under a sub-path of another origin, with
// a foreign stylesheet and two editors.

const ORIGIN = 'http://host.test';
const BASE = `${ORIGIN}/projects/demo/`;
const YAML = 'examples/heliostat-field.yaml';
const STL = 'examples/assets/control-room.stl';

/** Serve the host page and dist/lib under BASE; anything else is a failed request. */
async function serveHost(page: Page, failed: string[]) {
  await page.route(`${ORIGIN}/**`, async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (!path.startsWith('/projects/demo/')) return route.abort();
    const rel = path.slice('/projects/demo/'.length) || 'index.html';
    const file = rel.startsWith('lib/') ? join('dist', rel) : join('e2e/host', rel);
    try {
      await route.fulfill({ path: file });
    } catch {
      failed.push(path);
      await route.fulfill({ status: 404 });
    }
  });
  page.on('requestfailed', (r) => failed.push(r.url()));
  page.on('response', (r) => r.status() >= 400 && failed.push(r.url()));
}

// Browser-side globals of the host page. Typed here rather than imported
// from src/: the e2e project is compiled without the app's settings.
interface Handle {
  ready: Promise<void>;
  getText(): string | null;
  selectAt(line: number, column?: number): string | null;
  setDiagnostics(list: { message: string; line?: number; column?: number }[]): void;
  setTheme(theme: 'dark' | 'light' | 'system'): void;
  unmount(): void;
}
interface HostWindow {
  solsticeGui?: { mount(element: HTMLElement, options: object): Handle };
  editors: Record<string, Handle>;
  events: Record<string, unknown[]>;
}
// The host decides the colours: the system's setting must not reach the editors.
test.use({ colorScheme: 'light' });

test('two editors in a foreign host page, from the library build', async ({ page }) => {
  const errors: string[] = [];
  const failed: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await serveHost(page, failed);
  await page.goto(BASE);
  await page.waitForFunction(() => (window as unknown as HostWindow).solsticeGui !== undefined);

  const text = readFileSync(YAML, 'utf8');
  const stl = [...readFileSync(STL)];
  await page.evaluate(
    async ({ text, stl, yaml, stlPath }) => {
      const w = window as unknown as HostWindow;
      const mount = w.solsticeGui?.mount;
      if (!mount) throw new Error('library not loaded');
      w.events = { changeA: [], changeB: [], selectA: [] };
      const el = (id: string) => document.getElementById(id) as HTMLElement;
      w.editors = {
        // A: the scene with its STL, as a host holds it (Uint8Array).
        a: mount(el('a'), {
          yaml: { path: yaml, text },
          assets: { [stlPath]: new Uint8Array(stl) },
          runDir: 'examples',
          guardUnsaved: false,
          onChange: (c: { text: string }) => w.events.changeA?.push(c.text),
          onSelect: (s: unknown) => w.events.selectA?.push(s),
        }),
        // B: the same scene without its STL.
        b: mount(el('b'), {
          yaml: { path: yaml, text: text.replace('name: H2', 'name: H2b') },
          guardUnsaved: false,
          onChange: (c: { text: string }) => w.events.changeB?.push(c.text),
        }),
      };
      await Promise.all(Object.values(w.editors).map((e) => e.ready));
    },
    { text, stl, yaml: YAML, stlPath: STL },
  );

  const a = page.locator('#a');
  const b = page.locator('#b');
  // Both editors, each with its lazily loaded 3D view.
  for (const ed of [a, b]) {
    await expect(ed.locator('.sg-tree__label', { hasText: 'control_room' })).toBeVisible();
    await expect(ed.locator('canvas')).toBeVisible();
    // Host-owned files: no file buttons by default.
    await expect(ed.getByRole('button', { name: /Open files|Export/ })).toHaveCount(0);
    await expect(ed.getByRole('combobox', { name: 'Load example' })).toHaveCount(0);
    // Nor what the host's page shows or decides: name, layout switch.
    await expect(ed.locator('.sg-toolbar__title')).toHaveCount(0);
    await expect(ed.getByRole('group', { name: 'Panes' })).toHaveCount(0);
  }
  // A's host states the run folder, B's does not (its only folder: no choice to offer).
  await expect(a.getByRole('combobox', { name: 'Run folder' })).toHaveCount(0);

  // A narrow container: the switch is the only way from the 3D view to the
  // tree. Wide again, it is gone and both are back, whatever it showed.
  const resize = (width: string) => a.evaluate((el, w) => (el.style.width = w), width);
  await resize('390px');
  await expect(a.locator('.sg-panel--left')).toBeHidden();
  await a.getByRole('button', { name: 'Text' }).click();
  await expect(a.locator('.sg-panel--left')).toBeVisible();
  await expect(a.locator('canvas')).toBeHidden();
  await resize('');
  await expect(a.getByRole('group', { name: 'Panes' })).toHaveCount(0);
  await expect(a.locator('.sg-panel--left')).toBeVisible();
  await expect(a.locator('canvas')).toBeVisible();
  await expect(b.locator('.sg-tree__label', { hasText: 'H2b' })).toBeVisible();
  await expect(a.locator('.sg-tree__label', { hasText: 'H2b' })).toHaveCount(0);
  // The STL given as bytes is found; B, without it, reports it missing.
  await expect(a.locator('.sg-diag--warning')).toHaveCount(0);
  await expect(b.locator('.sg-diag--warning')).toContainText('STL not found');

  // Dark unless the host says otherwise, one editor at a time; its own colours win.
  const app = (ed: typeof a) => ed.locator('.solstice-gui');
  const night = 'rgb(22, 24, 29)';
  await expect(app(a)).toHaveCSS('background-color', night);
  await expect(app(b)).toHaveCSS('background-color', night);
  await expect(a.getByRole('combobox', { name: 'Theme' })).toHaveCount(0);
  await page.evaluate(() => (window as unknown as HostWindow).editors.b?.setTheme('light'));
  await expect(app(b)).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  await expect(app(b)).toHaveCSS('color-scheme', 'light');
  await expect(app(a)).toHaveCSS('background-color', night);
  await page.addStyleTag({ content: '.solstice-gui { --sg-bg: rgb(1, 2, 3); }' });
  await expect(app(b)).toHaveCSS('background-color', 'rgb(1, 2, 3)');

  // The host's rules do not reach the editor (CSS scoped under .solstice-gui).
  const undo = a.getByRole('button', { name: 'Undo' });
  const style = await undo.evaluate((el) => {
    const s = getComputedStyle(el);
    return { fontSize: s.fontSize, background: s.backgroundColor, boxSizing: s.boxSizing };
  });
  expect(style.fontSize).not.toBe('40px');
  // The host's `* { box-sizing: content-box }` loses to the scoped reset.
  expect(style.boxSizing).toBe('border-box');
  expect(style.background).not.toBe('rgb(255, 0, 0)');
  // Nor its padding: it would cut the title of a menu of fixed width.
  const add = a.getByRole('combobox', { name: 'Add entity' });
  await expect(add).toHaveCSS('padding', '0px');
  const slider = a.getByRole('slider').first();
  await expect(slider).toHaveCSS('padding', '0px');
  await expect(slider).toHaveCSS('border-top-width', '0px');
  await expect(slider).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  const h2 = await a
    .locator('h2')
    .first()
    .evaluate((el) => getComputedStyle(el).fontSize);
  expect(h2).not.toBe('60px');

  // Spec links: pinned to the commit the library was built from.
  await a.locator('.sg-tree__label', { hasText: 'control_room' }).click();
  await expect
    .poll(() => page.evaluate(() => (window as unknown as HostWindow).events.selectA?.at(-1)))
    .toMatchObject({ kind: 'entity', name: 'control_room' });
  const spec = b.locator('.sg-diag a', { hasText: 'spec' }).first();
  await expect(spec).toHaveAttribute(
    'href',
    /^https:\/\/github\.com\/eguillot\/solstice-gui\/blob\/[0-9a-f]{40}\/docs\/solstice-format\.md#/,
  );

  // An edit in A reaches A's host callback only, and getText.
  await a.getByRole('textbox', { name: 'translation x' }).fill('-25.5');
  await expect
    .poll(() => page.evaluate(() => (window as unknown as HostWindow).events.changeA?.length))
    .toBeGreaterThan(0);
  const textA = await page.evaluate(() => (window as unknown as HostWindow).editors.a?.getText());
  expect(textA).toContain('transform: {translation: [-25.5, -10, 0]}');
  expect(await page.evaluate(() => (window as unknown as HostWindow).events.changeB?.length)).toBe(
    0,
  );
  expect(
    await page.evaluate(() => (window as unknown as HostWindow).editors.b?.getText()),
  ).not.toContain('-25.5');

  // The place of a solver error (docs/EMBEDDING.md, "Solver errors") brings its node into view.
  const line = text.slice(0, text.indexOf('name: control_room')).split('\n').length;
  await a.locator('.sg-panel--left').evaluate((el) => (el.scrollTop = 0));
  const room = await page.evaluate(
    (at) => (window as unknown as HostWindow).editors.a?.selectAt(at),
    line,
  );
  expect(room).toMatch(/\/?entity$/);
  await expect(a.locator('.sg-tree__label--selected')).toContainText('control_room');
  await expect(a.locator('.sg-tree__label--selected')).toBeInViewport();

  // The host's messages: listed, a click shows the node, also from the 3D view
  // of a narrow container; gone with the next edit.
  await resize('390px');
  await expect(a.locator('.sg-panel--left')).toBeVisible(); // "Text" was chosen above
  await a.getByRole('button', { name: '3D' }).click();
  await expect(a.locator('.sg-panel--left')).toBeHidden();
  await page.evaluate(
    (at) =>
      (window as unknown as HostWindow).editors.a?.setDiagnostics([
        { message: 'a solver error', line: at, column: 5 },
      ]),
    line,
  );
  const message = a.locator('.sg-diag', { hasText: 'a solver error' });
  await a.locator('.sg-diagnostics__summary').click(); // folded on a compact layout
  await message.getByRole('button').click();
  await expect(a.locator('.sg-tree__label--selected')).toBeInViewport();
  await expect(b.locator('.sg-diag', { hasText: 'a solver error' })).toHaveCount(0);
  await resize('');
  await expect(message).toContainText('Solstice');
  if (process.env.SAVE_HOST_PNG) await page.screenshot({ path: process.env.SAVE_HOST_PNG });
  await a.getByRole('textbox', { name: 'translation x' }).fill('-26');
  await expect(message).toHaveCount(0);

  // Unmounting A leaves B working.
  await page.evaluate(() => (window as unknown as HostWindow).editors.a?.unmount());
  await expect(a.locator('*')).toHaveCount(0);
  // The label starts with the kind's icon.
  await b.locator('.sg-tree__label', { hasText: /^\W*tower$/ }).click();
  await expect(b.locator('.sg-props__source')).toContainText('name: tower');

  expect(errors).toEqual([]);
  expect(failed).toEqual([]);
});

test('a button of the host finds the text just typed', async ({ page }) => {
  await serveHost(page, []);
  await page.goto(BASE);
  await page.waitForFunction(() => (window as unknown as HostWindow).solsticeGui !== undefined);
  await page.evaluate(async (yaml) => {
    const w = window as unknown as HostWindow & { ran: string };
    let text = yaml;
    const run = document.createElement('button');
    run.textContent = 'Run';
    run.addEventListener('click', () => (w.ran = text));
    document.body.prepend(run);
    const editor = w.solsticeGui?.mount(document.getElementById('a') as HTMLElement, {
      yaml: { path: 'a.yaml', text: yaml },
      followTyping: 'pause',
      onChange: (change: { text: string }) => (text = change.text),
    });
    await editor?.ready;
  }, '- sun: {dni: 1}\n');
  await page
    .getByRole('button', { name: 'YAML' })
    .or(page.getByRole('tab', { name: 'YAML' }))
    .click();
  const content = page.locator('.cm-content');
  await content.click();
  await page.keyboard.press('Control+Home');
  await page.keyboard.type('# typed');
  // At once, before the pause ends.
  await page.evaluate(() =>
    [...document.querySelectorAll('button')].find((b) => b.textContent === 'Run')?.click(),
  );
  expect(await page.evaluate(() => (window as unknown as { ran: string }).ran)).toBe(
    '# typed- sun: {dni: 1}\n',
  );
});
