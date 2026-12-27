// Every gate of `app check` and of `starci check` says what it decides reuse on (cache/declarations.mts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { APP_GATES, HARNESS_GATES, type GateDeclaration } from '../cache/declarations.mjs';
import { CHECK_GRAPH } from '../cache/schedule.mjs';
import { FAMILIES } from '../cache/types.mjs';

/** What may stand in a key only with a reason: a version number, a whole lock file, a whole tree or a whole side. */
const WIDE = /\bversion\b|whole (?:lock|package|side|tree)/iu;

function faults(gates: Readonly<Record<string, GateDeclaration>>, ids: readonly string[]): string[] {
  return ids.flatMap((id) => {
    const gate = gates[id];
    if (gate === undefined) return [`${id}: no declaration`];
    if ('never' in gate) return gate.never.trim() === '' ? [`${id}: keeps no record and does not say why`] : [];
    if ([gate.judge, gate.reads, gate.unit].some((text) => text.trim() === '')) return [`${id}: judge, reads or unit is empty`];
    return WIDE.test(`${gate.judge} ${gate.reads}`) && (gate.wider ?? '').trim() === '' ? [`${id}: a version, a whole lock, tree or side in its key and no reason`] : [];
  });
}

test('every gate of app check has a declaration, and a wide key says why', () => {
  const ids = [...new Set([...CHECK_GRAPH.map((spec) => spec.id), ...FAMILIES, 'codecov'])];
  assert.deepEqual(faults(APP_GATES, ids), []);
  assert.deepEqual(Object.keys(APP_GATES).sort(), [...ids].sort(), 'no declaration of a gate that is gone');
});

test('every step of the harness check has a declaration, and a wide key says why', () => {
  const steps = fs.readFileSync(new URL('../../../cli/src/shared/release/check-steps.ts', import.meta.url), 'utf8');
  const union = /readonly kind: ((?:"[a-z]+"(?: \| )?)+)/u.exec(steps)?.[1];
  assert.ok(union, 'the step kinds of the harness gate are read from its source');
  const kinds = union.split(' | ').map((kind) => kind.trim().replaceAll('"', ''));
  assert.deepEqual(faults(HARNESS_GATES, kinds), []);
  assert.deepEqual(Object.keys(HARNESS_GATES).sort(), kinds.sort());
});

test('a declaration without a reason for a wide key is a fault', () => {
  assert.deepEqual(faults({ x: { judge: 'the tool, by its version', reads: 'the file', unit: 'file' } }, ['x', 'y']), ['x: a version, a whole lock, tree or side in its key and no reason', 'y: no declaration']);
});
