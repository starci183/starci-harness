// One fact of a path, one line: the mechanism every rule's findings pass through (refused-place.mts).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { onePerPlace } from './refused-place.mjs';

const codes = (findings: ReadonlyArray<{ code: string; path: string; slot?: string; kind?: string }>): string[] => onePerPlace(findings).map((finding) => finding.code);

test('a rule that names why a path is refused silences the general line', () => {
  const path = 'be/.env.example';
  assert.deepEqual(codes([{ code: 'HFS_FORBIDDEN_PRESENT', path }, { code: 'ENV_EXAMPLE_DRIFT', path }, { code: 'HFS_PLAINTEXT_SECRET', path }]), ['HFS_PLAINTEXT_SECRET']);
});

test('a refused file gets no further line, and a secret line is never dropped', () => {
  const path = 'be/src/features/api/orders/helpers/x.ts';
  assert.deepEqual(codes([{ code: 'BE_FEATURE_SHAPE', path }, { code: 'BE_MODULE_SHAPE', path }, { code: 'HFS_SLOT_UNDECLARED', path }, { code: 'HFS_PLAINTEXT_SECRET', path }]),
    ['BE_FEATURE_SHAPE', 'HFS_PLAINTEXT_SECRET']);
});

test('a script under a folder nobody owns keeps its secret lines', () => {
  assert.deepEqual(codes([{ code: 'HFS_SLOT_UNDECLARED', path: 'be/scripts/' }, { code: 'HFS_SCRIPT_XTRACE', path: 'be/scripts/task.sh' }]), ['HFS_SLOT_UNDECLARED', 'HFS_SCRIPT_XTRACE']);
});

test('a refused folder silences everything below it', () => {
  assert.deepEqual(codes([{ code: 'HFS_SLOT_UNDECLARED', path: 'be/src/misc/' }, { code: 'BE_SOURCE_FORM', path: 'be/src/misc/a.ts' }]), ['HFS_SLOT_UNDECLARED']);
});

test('a spec in a wrong place is said once', () => {
  const path = 'be/src/features/api/orders/transport/http/live.controller.spec.ts';
  assert.deepEqual(codes([{ code: 'BE_SPEC_PLACEMENT', path }, { code: 'BE_FEATURE_SHAPE', path }, { code: 'BE_SPEC_PLACEMENT', path }]), ['BE_SPEC_PLACEMENT']);
});

test('an undeclared kind is said on hfs.json only; another slot that is off keeps its line', () => {
  assert.deepEqual(onePerPlace([
    { code: 'BE_KIND_DECLARATION', path: 'hfs.json', kind: 'reactors' },
    { code: 'HFS_SLOT_NOT_ENABLED', path: 'be/src/features/reactors/orders/index.ts' },
    { code: 'HFS_SLOT_NOT_ENABLED', path: 'be/src/modules/events/bus/index.ts' },
  ]).map((finding) => finding.path), ['hfs.json', 'be/src/modules/events/bus/index.ts']);
});

test('a key kept in package.json does not silence the rest of the file', () => {
  assert.deepEqual(codes([{ code: 'HFS_TOOL_CONFIG_LOCAL', path: 'package.json' }, { code: 'HFS_PINS', path: 'package.json' }]), ['HFS_TOOL_CONFIG_LOCAL', 'HFS_PINS']);
});
