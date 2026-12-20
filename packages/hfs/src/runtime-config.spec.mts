import assert from 'node:assert/strict';
import test from 'node:test';
import { validateConfig } from '../runtime/engine/config.mjs';
import { isAppRouterSegment } from '../runtime/engine/admission.mjs';

void test('old host settings load without dispatching work or changing release settings', () => {
  const active = { language: 'vi', release: { suite: 'local' }, uat: { maxConcurrent: 3 } };
  const previous = { ...active, model: null, effort: 'medium', orca: { maxWorkerDepth: 4 }, allocation: { grants: [] } };
  assert.deepEqual(validateConfig(previous), active);
  assert.equal(previous.orca.maxWorkerDepth, 4);
  assert.throws(() => validateConfig({ ...previous, release: { suite: 'none' } }));
  assert.throws(() => validateConfig({ ...previous, roots: { temp: 'relative' } }));
  assert.throws(() => validateConfig({ ...previous, unexpected: true }));
});

void test('dynamic route names are still literal path segments', () => {
  assert.ok(isAppRouterSegment('[id]'));
  assert.ok(isAppRouterSegment('[[...slug]]'));
  assert.equal(isAppRouterSegment('[a-z]*'), false);
});
