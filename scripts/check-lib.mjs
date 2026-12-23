// Checks the library build in dist/lib (npm run build:lib), ADR 0006:
// relative chunk imports (resolved from the module's URL, any base path),
// React in production mode, scoped stylesheet, types, pinned spec links.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = 'dist/lib';
const errors = [];
const need = (cond, message) => cond || errors.push(message);

for (const f of ['solstice-gui.js', 'style.css', 'types/index.d.ts', 'THIRD_PARTY_LICENSES.txt'])
  need(existsSync(join(dir, f)), `missing ${dir}/${f}`);

const chunks = readdirSync(dir).filter((f) => f.endsWith('.js'));
for (const f of chunks) {
  const code = readFileSync(join(dir, f), 'utf8');
  const specifiers = [
    // Static imports and re-exports, at the start of a line in the bundle.
    ...code.matchAll(/^(?:import|export)\b[^;'"]*?\bfrom\s*["']([^"']+)["']/gm),
    ...code.matchAll(/^import\s*["']([^"']+)["']/gm),
    ...code.matchAll(/\bimport\(\s*["']([^"']+)["']\s*\)/g),
  ].map((m) => m[1]);
  for (const s of specifiers)
    need(s.startsWith('./'), `${f}: import of "${s}" (bundle everything; chunks by ./ path)`);
  need(!/process\.env\.NODE_ENV/.test(code), `${f}: process.env.NODE_ENV left for the host`);
  need(!/["']\/assets\//.test(code), `${f}: absolute /assets/ path`);
}

const entry = readFileSync(join(dir, 'solstice-gui.js'), 'utf8');
need(/import\(["']\.\/Viewport-[^"']+\.js["']\)/.test(entry), 'the 3D view is not a lazy chunk');
need(
  /solstice-gui\/blob\/[0-9a-f]{40}\/docs\/solstice-format\.md/.test(entry),
  'default spec URL not pinned to a commit',
);

// The demo scenes belong to the standalone app (src/main.tsx), 1.8 MB with their STL files.
need(
  !chunks.some((f) => /PROMES-CNRS|control-room\.stl/.test(readFileSync(join(dir, f), 'utf8'))),
  'the built-in examples are in the library',
);

const css = readFileSync(join(dir, 'style.css'), 'utf8');
need(css.includes('.solstice-gui'), 'style.css: no .solstice-gui rule');
need(!/(^|[}\s,])(html|body|:root)\s*[{,]/.test(css), 'style.css: page-level rule');

const types = readFileSync(join(dir, 'types/index.d.ts'), 'utf8');
need(/export \{ mount \}/.test(types), 'types/index.d.ts: no mount export');
need(!/\.css['"]/.test(types), 'types/index.d.ts: CSS import');

if (errors.length) {
  console.error(`check-lib: ${errors.length} problem(s)\n- ${errors.join('\n- ')}`);
  process.exit(1);
}
console.log(`check-lib: ${dir} OK (${chunks.length} chunks)`);
