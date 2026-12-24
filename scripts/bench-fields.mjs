// Measures the editor on heliostat fields (issue #92). Run by hand, not in CI:
//   npm run build && npm run bench -- --heliostats 1000
// It prints the time to read a scene (in Node), then to load it, select a
// heliostat, rename it and turn the view in Chromium. Figures depend on the
// machine: compare runs made on the same one. Options:
//   --heliostats N   heliostats of the generated field (1000)
//   --facets N       mirrors per heliostat (1)
//   --bands N        distance bands, each with its focal length; 0 = one focal
//                    length per heliostat (4)
//   --gpu            open a window and use the graphics card; without it,
//                    drawing is done in software
//   --channel NAME   use an installed browser, chrome or msedge, instead of the
//                    one of Playwright (which has none for older systems)
//   --write FILE     only write the generated field (e.g. in local/)
//   FILE...          measure these scenes instead of a generated one
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from '@playwright/test';
import { preview, runnerImport } from 'vite';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    heliostats: { type: 'string', default: '1000' },
    facets: { type: 'string', default: '1' },
    bands: { type: 'string', default: '4' },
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

async function measure(browser, url, file) {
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
  await step(async () => {
    const start = await now();
    await page.locator('input[type=file]').first().setInputFiles(file);
    out['load (ms)'] = await settled(start, 3000);
  });
  await step(async () => {
    // A heliostat, going by the names: renaming the tower would break the target of
    // every pivot that aims at one of its anchors.
    const top = '.sg-tree > li'; // entities of the file, not those of templates
    const entity = '.sg-tree__label[data-kind="entity"]';
    const entities = page.locator(`${top} > ${entity}, ${top} > details > summary > ${entity}`);
    const others = entities.filter({ hasNotText: /tower|receiver|target/i });
    const row = ((await others.count()) > 0 ? others : entities).first();
    const start = await now();
    await row.click();
    out['select (ms)'] = await settled(start, 1000);
    const name = page.getByRole('textbox', { name: 'name' }).first();
    const edited = await now();
    await name.fill(`${await name.inputValue()}_2`);
    out['edit (ms)'] = await settled(edited, 1500);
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
  out['memory (MB)'] = await page.evaluate(() => (performance.memory?.usedJSHeapSize ?? NaN) / 1e6);
  await page.close();
  return out;
}

const generated = positionals.length === 0;
const text = generated ? field(count('heliostats', 1), count('facets', 1), count('bands', 0)) : '';
if (values.write) {
  mkdirSync(dirname(values.write), { recursive: true });
  writeFileSync(values.write, text);
  console.log(`${values.write}: ${(text.length / 1e6).toFixed(1)} MB`);
} else {
  if (!existsSync('dist/index.html')) throw new Error('no build: run `npm run build` first');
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
  const server = await preview({ preview: { port: 0 }, logLevel: 'error' });
  try {
    let files = positionals;
    if (generated) {
      files = [join(dir, `field-${values.heliostats}x${values.facets}-${values.bands}.yaml`)];
      writeFileSync(files[0], text);
    }
    for (const file of files) {
      console.log(`\n${basename(file)}`);
      const { yaml, model } = await readInNode(readFileSync(file, 'utf8'));
      const row = { 'YAML, Node (ms)': yaml, 'model, Node (ms)': model };
      Object.assign(row, await measure(browser, server.resolvedUrls.local[0], file));
      for (const [name, value] of Object.entries(row))
        console.log(`  ${name.padEnd(24)}${value < 10 ? value.toFixed(1) : Math.round(value)}`);
    }
  } finally {
    await browser.close();
    await server.close();
    rmSync(dir, { recursive: true, force: true });
  }
}
