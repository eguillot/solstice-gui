// Measures the editor on heliostat fields (issue #92). Run by hand, not in CI:
//   npm run build && npm run bench -- --heliostats 1000
// It prints the time to read a scene (in Node), then to load it, select a
// heliostat, rename it, change a shape, type in the YAML and turn the view in
// Chromium. Figures depend on the machine: compare runs made on the same one.
// Options:
//   --heliostats N   heliostats of the generated field (1000)
//   --facets N       mirrors per heliostat (1)
//   --bands N        distance bands, each with its focal length; 0 = one focal
//                    length per heliostat (4)
//   --profile        say where the time of each step goes: makes its own build,
//                    whose functions keep their names, so ignores dist/. The
//                    profiler slows the script down: read shares, not times
//   --collapse       close every row of the tree once the scene is loaded: what
//                    is saved is the cost of the rows
//   --gpu            open a window and use the graphics card; without it,
//                    drawing is done in software
//   --channel NAME   use an installed browser, chrome or msedge, instead of the
//                    one of Playwright (which has none for older systems)
//   --write FILE     only write the generated field (e.g. in local/)
//   FILE...          measure these scenes instead of a generated one
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { SourceMap } from 'node:module';
import { basename, dirname, join } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from '@playwright/test';
import { build, preview, runnerImport } from 'vite';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    heliostats: { type: 'string', default: '1000' },
    facets: { type: 'string', default: '1' },
    bands: { type: 'string', default: '4' },
    profile: { type: 'boolean', default: false },
    collapse: { type: 'boolean', default: false },
    gpu: { type: 'boolean', default: false },
    channel: { type: 'string' },
    write: { type: 'string' },
  },
});

function count(name, min) {
  const n = Number(values[name]);
  if (!Number.isInteger(n) || n < min) throw new Error(`--${name}: an integer from ${min}`);
  return n;
}

/**
 * A field in the form solsticepy writes: facets shared by band, then one
 * template and one entity per heliostat. Mirrors aim at an anchor of the tower.
 */
function field(heliostats, facets, bands) {
  const columns = Math.ceil(Math.sqrt(facets));
  const width = 6 / columns;
  const half = width / 2 - 0.01;
  const radius = (i) => 60 + 9 * Math.sqrt(i);
  const count = bands || heliostats;
  const far = radius(heliostats);
  const focal = (b) => (100 + (far * (b + 1)) / count).toFixed(3);
  const out = [
    `- sun: {dni: 1000}
- material: &mirror_m {mirror: {reflectivity: 0.9, slope_error: 0.002}}
- material: &matte_m {matte: {reflectivity: 0.1}}
- geometry: &pylon_g [{material: *matte_m, cylinder: {height: 4, radius: 0.2, slices: 8}}]
- entity:
    name: tower
    primary: 0
    transform: {translation: [0, 0, 50]}
    geometry: [{material: *matte_m, cylinder: {height: 100, radius: 5, slices: 32}}]
    anchors: [{name: aim, position: [0, 0, 45]}]
`,
  ];
  for (let b = 0; b < count; b++) {
    out.push(`- geometry: &facet_g_${b}
  - material: *mirror_m
    parabol:
      focal: ${focal(b)}
      clip:
      - operation: AND
        vertices: [[${-half}, ${-half}], [${-half}, ${half}], [${half}, ${half}], [${half}, ${-half}]]
- template: &facets_t_${b}
    name: facets
    children:
`);
    for (let f = 0; f < facets; f++) {
      const x = ((f % columns) - (columns - 1) / 2) * width;
      const z = (Math.floor(f / columns) - (columns - 1) / 2) * width;
      out.push(
        `    - {name: facet_${f}, primary: 1, transform: {rotation: [-90, 0, 0], translation: [${x.toFixed(4)}, 0, ${z.toFixed(4)}]}, geometry: *facet_g_${b}}\n`,
      );
    }
  }
  for (let i = 0; i < heliostats; i++) {
    const r = radius(i);
    const a = i * 2.399963; // golden angle: an even spread
    const band = bands ? Math.min(bands - 1, Math.floor((r / far) * bands)) : i;
    out.push(`- template: &hst_t_${i}
    name: hst_${i}
    primary: 0
    geometry: *pylon_g
    children:
    - name: pivot
      transform: {translation: [0, 0, 5]}
      zx_pivot: {ref_point: [0, 0, 0], target: {anchor: tower.aim}}
      children: [*facets_t_${band}]
- entity:
    name: H_${i}
    transform: {translation: [${(r * Math.cos(a)).toFixed(3)}, ${(r * Math.sin(a)).toFixed(3)}, 0]}
    children: [*hst_t_${i}]
`);
  }
  return out.join('');
}

/** Counts draw calls, and the script time of each image that draws the scene. */
function instrument() {
  const m = { calls: 0, triangles: 0, last: 0, frames: [] };
  window.bench = m;
  const gl = WebGL2RenderingContext.prototype;
  const wrap = (proto, name, trianglesOf) => {
    const draw = proto?.[name];
    if (!draw) return;
    proto[name] = function (...args) {
      m.calls++;
      m.triangles += trianglesOf(args) / 3;
      m.last = performance.now();
      return draw.apply(this, args);
    };
  };
  const sum = (counts, offset, n) =>
    counts.slice(offset, offset + n).reduce((total, c) => total + c, 0);
  wrap(gl, 'drawArrays', (a) => a[2]);
  wrap(gl, 'drawElements', (a) => a[1]);
  wrap(gl, 'drawArraysInstanced', (a) => a[2] * a[3]);
  wrap(gl, 'drawElementsInstanced', (a) => a[1] * a[4]);
  const getExtension = gl.getExtension;
  const wrapped = new WeakSet();
  gl.getExtension = function (name) {
    const ext = getExtension.call(this, name);
    if (ext && name === 'WEBGL_multi_draw' && !wrapped.has(ext)) {
      wrapped.add(ext);
      const proto = Object.getPrototypeOf(ext);
      wrap(proto, 'multiDrawElementsWEBGL', (a) => sum(a[1], a[2], a[6]));
      wrap(proto, 'multiDrawArraysWEBGL', (a) => sum(a[3], a[4], a[5]));
    }
    return ext;
  };
  const request = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (callback) =>
    request((t) => {
      const { calls, triangles } = m;
      const start = performance.now();
      callback(t);
      // The axes of the corner are drawn apart: a few calls.
      if (m.triangles - triangles > 100)
        m.frames.push({
          start,
          script: performance.now() - start,
          calls: m.calls - calls,
          triangles: Math.round(m.triangles - triangles),
        });
    });
}

const median = (list) => [...list].sort((a, b) => a - b)[list.length >> 1];

async function readInNode(text) {
  const load = async (path) => (await runnerImport(path)).module;
  const { loadYaml } = await load('./src/yaml/load.ts');
  const { buildSceneModel } = await load('./src/model/scene.ts');
  const t0 = performance.now();
  const { doc } = loadYaml(text);
  const t1 = performance.now();
  buildSceneModel(doc);
  return { yaml: t1 - t0, model: performance.now() - t1 };
}

/** Where a function comes from, by the path of its source; the first match wins. */
const PARTS = [
  ['YAML library', /node_modules\/yaml\//],
  ['reading, model', /src\/(yaml|edit|model|schema|io)\//],
  ['meshes', /src\/geometry\/|node_modules\/clipper2/],
  ['3D scene', /src\/scene\/|node_modules\/(three|@react-three)/],
  ['YAML pane', /src\/ui\/(YamlEditor|yamlSync)|node_modules\/@?(codemirror|lezer|marijn)/],
  ['React', /node_modules\/(react|scheduler)/],
  ['tree', /src\/ui\/OutlineTree/],
  ['rest of the app', /src\//],
];

/** Self time of a CPU profile by part, in ms. Native code counts for its caller. */
function partsOf({ nodes, samples, timeDeltas }, dir) {
  const maps = new Map();
  const sourceOf = ({ url, lineNumber, columnNumber }) => {
    const name = /\/(assets\/[^/?]+\.js)/.exec(url)?.[1];
    if (!name) return undefined;
    if (!maps.has(name)) {
      const file = join(dir, `${name}.map`);
      maps.set(name, existsSync(file) && new SourceMap(JSON.parse(readFileSync(file, 'utf8'))));
    }
    return (maps.get(name) || undefined)?.findEntry(lineNumber, columnNumber)?.originalSource;
  };
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const parent = new Map(nodes.flatMap((n) => (n.children ?? []).map((c) => [c, n.id])));
  const known = new Map();
  const partOf = (id) => {
    if (id === undefined) return 'other script';
    if (known.has(id)) return known.get(id);
    const { callFrame } = byId.get(id);
    let part;
    if (callFrame.functionName === '(garbage collector)') part = 'freeing memory';
    else if (/^\((idle|program)\)$/.test(callFrame.functionName)) part = null;
    else {
      const source = sourceOf(callFrame);
      part = source && PARTS.find(([, path]) => path.test(source))?.[0];
      part ??= partOf(parent.get(id));
    }
    known.set(id, part);
    return part;
  };
  const times = new Map();
  samples.forEach((id, i) => {
    const part = partOf(id);
    if (part) times.set(part, (times.get(part) ?? 0) + timeDeltas[i] / 1000);
  });
  return times;
}

/** Starts to record where the time goes; the function returned stops, and gives it in ms. */
async function record(cdp, dir) {
  const read = async () => {
    const { metrics } = await cdp.send('Performance.getMetrics');
    return Object.fromEntries(metrics.map((m) => [m.name, m.value * 1000]));
  };
  await cdp.send('Profiler.start');
  const before = await read();
  return async () => {
    const after = await read();
    const { profile } = await cdp.send('Profiler.stop');
    const spent = (name) => after[name] - before[name];
    const times = partsOf(profile, dir);
    times.set('styles', spent('RecalcStyleDuration'));
    times.set('layout', spent('LayoutDuration'));
    return times;
  };
}

async function measure(browser, url, file, dir) {
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  page.setDefaultTimeout(30_000);
  await page.addInitScript(instrument);
  await page.goto(url);
  const now = () => page.evaluate(() => performance.now());
  /** Time from `from` to the last image, once nothing is drawn for `quiet` ms. */
  const settled = async (from, quiet) => {
    const handle = await page.waitForFunction(
      ([from, quiet]) => {
        const { last } = window.bench;
        return last > from && performance.now() - last > quiet && last - from;
      },
      [from, quiet],
      { polling: 100 },
    );
    return handle.jsonValue();
  };
  /** A step that cannot be measured does not lose the others. */
  const step = (run) =>
    run().catch((e) => console.error(`  not measured: ${e.message.split('\n')[0]}`));

  const out = {};
  const parts = new Map();
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Performance.enable');
  await cdp.send('Profiler.enable');
  /** Time from the start of an action to the last image it draws. */
  const timed = async (name, quiet, act) => {
    const stop = values.profile ? await record(cdp, dir) : undefined;
    try {
      const start = await now();
      await act();
      out[name] = await settled(start, quiet);
    } finally {
      const times = await stop?.();
      if (times) parts.set(name, times);
    }
  };
  /** How long a character takes to show, at the worst, while typing `text`. */
  const typing = async (name, text) => {
    await page.evaluate(() => {
      window.bench.keys = [];
      window.bench.listening ??=
        document.addEventListener(
          'keydown',
          () => {
            const start = performance.now();
            requestAnimationFrame(() =>
              setTimeout(() => window.bench.keys.push(performance.now() - start)),
            );
          },
          true,
        ) ?? true;
    });
    await page.keyboard.type(text, { delay: 100 });
    await page.waitForTimeout(3000);
    out[name] = Math.max(...(await page.evaluate(() => window.bench.keys)));
  };
  await step(async () => {
    await timed('load (ms)', 3000, () =>
      page.locator('input[type=file]').first().setInputFiles(file),
    );
    // Not by its role: Playwright would look at every element of the page.
    if (values.collapse)
      await page.locator('.sg-tree-tools button', { hasText: 'Collapse all' }).click();
    out['rows of the tree'] = await page
      .locator('.sg-tree')
      .evaluate((list) => Number(list.style.getPropertyValue('--sg-rows')));
    out['rows drawn'] = await page.locator('.sg-tree__label').count();
    out['page elements'] = await page.evaluate(() => document.querySelectorAll('*').length);
  });
  await step(async () => {
    // A heliostat, going by the names: renaming the tower would break the target of
    // every pivot that aims at one of its anchors.
    const entities = page // of the file, not those of templates
      .locator('.sg-tree > li[aria-level="1"]')
      .locator('.sg-tree__label[data-kind="entity"]');
    const others = entities.filter({ hasNotText: /tower|receiver|target/i });
    // Only the rows in view are in the page: scroll down to one.
    const panel = page.locator('.sg-panel--left');
    const scroll = () =>
      panel.evaluate((e) => {
        const before = e.scrollTop;
        e.scrollTop += e.clientHeight;
        return new Promise((r) => setTimeout(() => r(e.scrollTop > before), 50));
      });
    while ((await others.count()) === 0 && (await scroll()));
    const row = ((await others.count()) > 0 ? others : entities).first();
    await row.scrollIntoViewIfNeeded();
    await page.waitForTimeout(500);
    await timed('select (ms)', 1000, () => row.click());
    const name = page.locator('.sg-panel--right').getByRole('textbox', { name: 'name' }).first();
    const renamed = `${await name.inputValue()}_2`;
    await timed('rename (ms)', 1500, () => name.fill(renamed));
    await name.press('End');
    await typing('character in a form (ms)', 'abcdef');
  });
  await step(async () => {
    await page.locator('#sg-sun-azimuth').fill('200');
    await page.locator('#sg-sun-elevation').fill('4');
    await page.waitForTimeout(3000);
    await page.locator('#sg-sun-elevation').press('End');
    await typing('digit of the sun (ms)', '5.12');
  });
  await step(async () => {
    // A mirror: the first object with a focal length.
    // The search starts from the row selected: the first one, as definitions come first.
    await page.locator('.sg-panel--left').evaluate((e) => (e.scrollTop = 0));
    await page
      .locator('.sg-tree > li[aria-posinset="1"][aria-level="1"] .sg-tree__label')
      .click({ position: { x: 5, y: 8 } });
    const find = page.locator('.sg-tree-find input');
    await find.fill('parabol');
    if ((await page.locator('.sg-tree-find__count').textContent()) === 'Not found')
      throw new Error('no mirror with a focal length');
    // Reached through an alias, a mirror is read-only: go on to where it is defined.
    const focal = page.locator('.sg-panel--right').getByRole('textbox', { name: 'focal' }).first();
    for (let n = 0; n < 50; n++) {
      await find.press('Enter');
      await page.waitForTimeout(100);
      if ((await focal.count()) > 0 && (await focal.isEditable())) break;
    }
    const longer = String(Number(await focal.inputValue()) + 1);
    await page.waitForTimeout(1000);
    await timed('shape (ms)', 1500, async () => {
      await focal.fill(longer);
      await focal.press('Enter');
    });
  });
  await step(async () => {
    await page.getByRole('tab', { name: 'YAML' }).click();
    await page.locator('.cm-content').click();
    // A comment at the end of the file: the scene stays the same.
    await page.keyboard.press('Control+End');
    await page.waitForTimeout(1500);
    await typing('character in YAML (ms)', '# one two three');
    // From a character to the last image that follows, the pause included.
    await timed('type, then pause (ms)', 1500, () => page.keyboard.type('#'));
  });
  // Last: the camera glides on after the mouse, for a long time when images are slow.
  await step(async () => {
    const box = await page.locator('.sg-viewport__inner canvas').boundingBox();
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await page.evaluate(() => (window.bench.frames = []));
    await page.mouse.move(x - 100, y);
    await page.mouse.down();
    for (let i = 0; i < 12; i++) await page.mouse.move(x - 100 + i * 12, y + i * 3);
    await page.mouse.up();
    await page.waitForTimeout(2000);
    const frames = await page.evaluate(() => window.bench.frames);
    if (frames.length === 0) throw new Error('no image drawn while turning');
    out['draw calls'] = Math.max(...frames.map((f) => f.calls));
    out['triangles'] = Math.max(...frames.map((f) => f.triangles));
    out['script per image (ms)'] = median(frames.map((f) => f.script));
    out['between images (ms)'] = median(frames.slice(1).map((f, i) => f.start - frames[i].start));
  });
  await cdp.send('HeapProfiler.collectGarbage');
  out['memory in use (MB)'] = await page.evaluate(
    () => (performance.memory?.usedJSHeapSize ?? NaN) / 1e6,
  );
  await page.close();
  return { out, parts };
}

const generated = positionals.length === 0;
const text = generated ? field(count('heliostats', 1), count('facets', 1), count('bands', 0)) : '';
if (values.write) {
  mkdirSync(dirname(values.write), { recursive: true });
  writeFileSync(values.write, text);
  console.log(`${values.write}: ${(text.length / 1e6).toFixed(1)} MB`);
} else {
  if (!values.profile && !existsSync('dist/index.html'))
    throw new Error('no build: run `npm run build` first');
  // First: when the browser is missing, nothing is left open.
  const browser = await chromium.launch({
    headless: !values.gpu,
    ...(values.channel ? { channel: values.channel } : {}),
    args: [
      '--enable-precise-memory-info',
      ...(values.gpu ? [] : ['--use-gl=swiftshader', '--enable-unsafe-swiftshader']),
    ],
  });
  const dir = mkdtempSync(join(tmpdir(), 'bench-fields-'));
  let server;
  try {
    const outDir = values.profile ? join(dir, 'app') : 'dist';
    if (values.profile)
      await build({ logLevel: 'error', build: { outDir, minify: false, sourcemap: true } });
    server = await preview({ preview: { port: 0 }, build: { outDir }, logLevel: 'error' });
    let files = positionals;
    if (generated) {
      files = [join(dir, `field-${values.heliostats}x${values.facets}-${values.bands}.yaml`)];
      writeFileSync(files[0], text);
    }
    for (const file of files) {
      console.log(`\n${basename(file)}`);
      const { yaml, model } = await readInNode(readFileSync(file, 'utf8'));
      const row = { 'YAML, Node (ms)': yaml, 'model, Node (ms)': model };
      const { out, parts } = await measure(browser, server.resolvedUrls.local[0], file, outDir);
      for (const [name, value] of Object.entries({ ...row, ...out })) {
        console.log(`  ${name.padEnd(28)}${value < 10 ? value.toFixed(1) : Math.round(value)}`);
        const times = [...(parts.get(name) ?? [])].sort((a, b) => b[1] - a[1]);
        for (const [part, ms] of times)
          if (ms >= 5) console.log(`    ${part.padEnd(26)}${Math.round(ms)}`);
      }
    }
  } finally {
    await browser.close();
    await server?.close();
    rmSync(dir, { recursive: true, force: true });
  }
}
