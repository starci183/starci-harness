// The runs nobody could follow and the ones that died.
// contexts/work/lane.md: a whole-program part of the structure step (cache/hfs-family.mts) is judged again when something its run read changed, and only then. The
// children run for real over a small app; the fingerprint stands still, so what is judged again is the key's doing alone.
import test from 'node:test';
import assert from 'node:assert/strict';
import { git } from './git.mjs';
import type { HeavyNodeRun } from '../runtime/scripts/api/node/run-node.mjs';
import { write } from '../test/helpers/check-cache-structure-support.mjs';
import { app, parallelNode, runPass as pass } from '../test/helpers/check-cache-structure-reads-support.mjs';

test('an analysis that cannot be followed is named with its reason and its seconds, a followed one is not', async (t) => {
  const root = app(t);
  const child = parallelNode();
  const lost: HeavyNodeRun = async (request) => child(request.label.endsWith('machine be') ? { ...request, env: { ...request.env, NODE_OPTIONS: '' } } : request);
  const { unfollowed } = (await pass(root, { execute: lost, realMachine: true })).pass;
  // The double answers for the emit without a child, so nobody followed that one either.
  assert.deepEqual(unfollowed.map(({ name, why }) => [name, why]), [['contract emit', 'no child wrote its reads'], ['machine be', 'no child wrote its reads']]);
  assert.ok((unfollowed[0]?.seconds ?? 0) > 0);
  assert.deepEqual((await pass(root, { execute: lost, realMachine: true })).pass.unfollowed, [], 'a verdict that stands repeats nothing');
});

test('an emit worker that died leaves no record of the contracts; one that refused the app does', async (t) => {
  const root = app(t);
  const emitted = async (status: number, stderr: string) => (await pass(root, { execute: parallelNode(async () => ({ status, signal: null, stdout: '', stderr })) })).hfs.filter((record) => record.step === 'contract-emit').length;
  assert.equal(await emitted(134, ''), 0, 'killed');
  assert.equal(await emitted(1, 'FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory'), 0, 'its launcher answered for it');
  assert.equal(await emitted(1, 'TypeError: the resolver has no type'), 1, 'a real red');
});

test('a machine whose run was not followed is judged again for a migration as well', async (t) => {
  const root = app(t);
  await pass(root);
  assert.deepEqual((await pass(root)).calls, []);
  write(root, 'db/migrations/main/20260101000000_orders.sql', 'create table public.orders (id int primary key);\n');
  git(root, ['add', '-A']);
  assert.deepEqual((await pass(root)).calls.length, 1);
});
