import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Plugin } from 'vite';

/** The scenes by PROMES-CNRS of _Load example_, whose STL files carry no notice of their own. */
const EXAMPLES = `Example scenes by PROMES-CNRS — GPL-3.0-or-later

microsolr.yaml, pylon.stl, support-tube.stl: Copyright (C) CNRS 2017.
linear-fresnel.yaml, dampers.stl, solar-tower.yaml: Copyright (C) CNRS 2018.
Tutorials of https://www.labex-solstice.fr/solstice-software/, under the GNU
General Public License, version 3 or (at your option) any later version:
https://www.gnu.org/licenses/`;

/**
 * Emits THIRD_PARTY_LICENSES.txt next to a build: the name, version, licence
 * and licence text of every package whose code ended up in the bundle. The
 * bundled packages (React, three.js, CodeMirror…) are MIT, ISC, BSD or
 * Apache licensed, which ask for their notices to travel with the code.
 */
export function thirdPartyLicenses(): Plugin {
  return {
    name: 'third-party-licenses',
    apply: 'build',
    generateBundle(_options, bundle) {
      const dirs = new Map<string, string>();
      let examples = false;
      for (const out of Object.values(bundle)) {
        if (out.type !== 'chunk') continue;
        for (const id of out.moduleIds) {
          if (/\/examples\/(microsolr|linear-fresnel|solar-tower)\.yaml/.test(id)) examples = true;
          const at = id.lastIndexOf('node_modules/');
          if (at < 0) continue;
          const rest = id.slice(at + 'node_modules/'.length).split('/');
          const name = rest[0]?.startsWith('@') ? `${rest[0]}/${rest[1]}` : (rest[0] ?? '');
          dirs.set(name, id.slice(0, at + 'node_modules/'.length) + name);
        }
      }
      const sections = [...dirs]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([name, dir]) => {
          const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as {
            version?: string;
            license?: string;
            author?: string | { name?: string };
            repository?: string | { url?: string };
          };
          const file = existsSync(dir)
            ? readdirSync(dir).find((f) => /^(licen[cs]e|copying)(\.|$)/i.test(f))
            : undefined;
          // A few packages publish no licence file: name the author and the
          // repository, where the licence text lives.
          const author = typeof pkg.author === 'string' ? pkg.author : pkg.author?.name;
          const repo = typeof pkg.repository === 'string' ? pkg.repository : pkg.repository?.url;
          const text = file
            ? readFileSync(join(dir, file), 'utf8').trim()
            : `No licence file in the published package. Author: ${author ?? 'unknown'}. ` +
              `Licence text: ${repo ?? 'see the package'}.`;
          return `${name} ${pkg.version ?? ''} — ${pkg.license ?? 'unknown'}\n\n${text}`;
        });
      this.emitFile({
        type: 'asset',
        fileName: 'THIRD_PARTY_LICENSES.txt',
        source:
          'Third-party packages bundled in this build of solstice-gui (GPL-3.0-or-later).\n\n' +
          [...sections, ...(examples ? [EXAMPLES] : [])].join(`\n\n${'-'.repeat(78)}\n\n`) +
          '\n',
      });
    },
  };
}
