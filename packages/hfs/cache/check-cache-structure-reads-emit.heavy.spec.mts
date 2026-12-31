// The contract emit: its workers, the packages they load and what hfs.json says of the apps.
// contexts/work/lane.md: a whole-program part of the structure step (cache/hfs-family.mts) is judged again when something its run read changed, and only then. The
// children run for real over a small app; the fingerprint stands still, so what is judged again is the key's doing alone.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { appRepo, write } from '../test/helpers/check-cache-structure-support.mjs';
import { APP, emitted, lock } from '../test/helpers/check-cache-structure-reads-support.mjs';

test('the contract of an app is emitted again for the packages its workers load and for what hfs.json says of the apps, not for another pin', async (t) => {
  const root = appRepo(t, { ...APP, 'be/apps/api/src/app.module.ts': 'export class AppModule {}\n' });
  assert.deepEqual(await emitted(root), ['api schema-worker.mjs']);
  assert.deepEqual(await emitted(root), []);
  write(root, 'package-lock.json', lock('2.0.0', '2.0.0'));
  assert.deepEqual(await emitted(root), [], 'no worker loads either package');
  write(root, 'package-lock.json', lock('2.0.0', '2.0.0').replace('5.9.3', '5.9.4'));
  assert.deepEqual(await emitted(root), ['api schema-worker.mjs'], 'the compiler the worker loads');
  const declared = JSON.parse(fs.readFileSync(path.join(root, 'hfs.json'), 'utf8')) as { sides: { be: { apps: Record<string, string>[] } } };
  for (const one of declared.sides.be.apps) if (one['name'] === 'api') one['contract'] = 'rest';
  write(root, 'hfs.json', JSON.stringify(declared));
  assert.deepEqual(await emitted(root), ['api rest-worker.mjs'], 'the app declares another contract');
});
