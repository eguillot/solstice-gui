import { expect, it } from 'vitest';
import { buildSceneModel } from '../src/model/scene';
import { loadYaml } from '../src/yaml/load';

const report = (body: string) =>
  buildSceneModel(loadYaml('- sun: {dni: 1}\n' + body).doc).diagnostics.map((d) => [
    d.severity,
    d.message,
  ]);
const LOOP = '`*t` is used inside `&t`: it would contain itself';

// spec: solstice-format.md#entity — an entity is not among its own descendants (review #73).
it('reports a template that contains itself, once', () => {
  const t = '- template: &t {name: p, children: [{name: c, children: [*t]}]}\n';
  expect(report(t)).toEqual([['warning', `unused template (Solstice does not read it): ${LOOP}`]]);
  expect(
    report(`${t}- entity: {name: a, children: [*t]}\n- entity: {name: b, children: [*t]}\n`),
  ).toEqual([['error', LOOP]]);
});

it('says nothing of a template used twice', () => {
  expect(
    report(
      '- template: &t {name: p}\n- entity: {name: a, children: [*t]}\n- entity: {name: b, children: [*t]}\n',
    ),
  ).toEqual([]);
});
