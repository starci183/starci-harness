import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MACHINE_VERSION, withMachine } from '../runtime/engine/db/machine.mjs';
import { validateConfig } from '../runtime/engine/config.mjs';
import { isAppRouterSegment } from '../runtime/engine/admission.mjs';

void test('host config refuses unsupported settings and invalid release overrides', () => {
  const active = { language: 'vi', release: { suite: 'local' } };
  assert.deepEqual(validateConfig(active), active);
  assert.throws(() => validateConfig({ ...active, release: { suite: 'none' } }));
  assert.throws(() => validateConfig({ ...active, roots: { temp: 'relative' } }));
  assert.throws(() => validateConfig({ ...active, unexpected: true }));
  assert.throws(() => validateConfig({ ...active, uat: { maxConcurrent: 3 } }), /unknown configuration keys uat/);
});

void test('dynamic route names are still literal path segments', () => {
  assert.ok(isAppRouterSegment('[id]'));
  assert.ok(isAppRouterSegment('[[...slug]]'));
  assert.equal(isAppRouterSegment('[a-z]*'), false);
});

void test('a fresh machine store reopens with its registry intact and refuses unrecognized schema changes', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'hfs-registry-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const options = { file: join(root, 'machine.sqlite'), env: { STARCI_LOCAL_ROOT: root } as NodeJS.ProcessEnv };
  withMachine((m) => {
    assert.equal(m.db.prepare('PRAGMA user_version').get()?.user_version, MACHINE_VERSION);
    assert.deepEqual(m.db.prepare('PRAGMA foreign_key_check').all(), []);
    assert.deepEqual(m.db.prepare('SELECT controller FROM controller_modes ORDER BY controller').all().map(row => row.controller), ['gc', 'host', 'resource']);
    m.registerLedger({ ledgerId: 'fixture', name: 'fixture', repoRoot: root, file: join(root, 'fixture.sqlite') });
  }, options);
  withMachine((m) => {
    assert.equal(m.listLedgers().length, 1);
    m.db.exec('CREATE TABLE unexpected (value TEXT)');
  }, options);
  assert.throws(() => withMachine(() => {}, options), { code: 'STARCI_MACHINE_SCHEMA_OLD' });
});
