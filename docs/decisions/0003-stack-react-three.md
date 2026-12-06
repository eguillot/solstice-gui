# ADR 0003 — Stack: Vite, React 19, three.js / react-three-fiber, Zustand

**Status:** accepted (2026-12)

## Context
We need a 3D viewer with a reactive UI (tree, forms), fast dev loop, strict
typing and easy static hosting.

## Decision
| Need | Choice | Why |
|---|---|---|
| Build | Vite 8 + TypeScript 6 (strict) | fast, static output. TypeScript 7 (native) is not yet supported by typescript-eslint (`<6.1`) |
| UI | React 19 | required by @react-three/fiber 9 |
| 3D | three.js + @react-three/fiber 9 + @react-three/drei 10 | declarative scene, OrbitControls/Grid helpers, `STLLoader` |
| State | Zustand 5 | small, no boilerplate, works outside React |
| YAML | `yaml` 2 | Document/CST API with source ranges, YAML 1.1 mode |
| Tests | Vitest (+ Playwright later) | Vite-native |
| Quality | ESLint 10 (typescript-eslint strict), Prettier | |
| Package manager | npm | no extra tool for non-JS contributors |

Deferred to their milestone, each with its own ADR when added:
- **2D clipping** (M2): `clipper2-js` preferred over `polygon-clipping`
  (robustness on degenerate cases, maintained); evaluate `polyclip-ts` too.
- **Triangulation** (M2): `earcut` for the clipped region, but quadrics need
  grid refinement before lifting to `z = f(x, y)`: earcut alone yields large
  triangles that misrepresent curvature.
- **YAML editor** (M3): CodeMirror 6.

## Consequences
- Meshers stay framework-free (typed arrays) so they can be tested in Node
  and moved to a Web Worker if needed.
- Bundle size dominated by three.js (~600 kB min); acceptable for a tool.
