// proves: DB_CLI_FAILED
// `db migrate` applies every pending file through ONE start of the client (db/psql-script.mts), whichever client it is: the psql of the computer, a throwaway container of
// the client image, or the database's own container. A red file in the middle leaves the ones before it applied and recorded, and is named with the line of its own file.
import test from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { loadDatabase, migrateDatabase } from './migrate.mjs';
import { psqlScript } from './psql-script.mjs';
import { stackContext } from '../stack/context.mjs';
import type { Spawn, RunResult } from '../stack/context.mjs';
import { mkdtemp } from '../test/helpers/tmpdir.mjs';
import { playScript, scriptOf } from '../test/helpers/psql-script-double.mjs';

const MANY = 80;
const nameAt = (index: number): string => `2026110100${String(Math.floor(index / 60)).padStart(2, '0')}${String(index % 60).padStart(2, '0')}_step-${String(index)}.sql`;

/** An app of 80 migrations and a client that keeps a ledger in memory. `host` false: this computer has no psql, so each start is a `docker run`. */
function world(t: TestContext, { host = true, red }: { host?: boolean; red?: number } = {}) {
  const root = mkdtemp(t, 'hfs-one-client-');
  const chain = path.join(root, 'db', 'migrations', 'core');
  fs.mkdirSync(chain, { recursive: true });
  fs.writeFileSync(path.join(root, 'hfs.json'), JSON.stringify({ hfs: 3, kind: 'app', project: 'proof', databases: { core: { schema: 'public', apps: ['api'] } } }));
  for (let index = 0; index < MANY; index += 1) fs.writeFileSync(path.join(chain, nameAt(index)), `create table t${String(index)} (id int);\n${index === red ? 'select * from missing;\n' : ''}`);
  const recorded: string[] = [];
  const writes: string[] = [];
  const spawn = ((command: string, args: readonly string[]) => {
    if (!host && command === 'psql') return { status: null, stdout: '', stderr: '', error: Object.assign(new Error('no psql'), { code: 'ENOENT' }) };
    // The image sees the script at the place it is mounted; the double reads it where it lies.
    const source = args.find((arg) => arg.startsWith('type=bind,source='))?.replace(/^type=bind,source=(.*),target=.*$/u, '$1');
    const said = source === undefined ? args : ['-f', source];
    if (scriptOf(said) !== undefined) {
      writes.push(command);
      return playScript(said, (_file, version) => { recorded.push(version); }, 'select * from missing');
    }
    const sql = String(args.at(-1));
    if (sql.includes('to_regclass')) return { status: 0, stdout: `[{"present":${String(recorded.length > 0)}}]`, stderr: '' };
    return { status: 0, stdout: sql.includes('order by version') ? JSON.stringify(recorded.map((version) => ({ version }))) : '[]', stderr: '' };
  }) as unknown as Spawn;
  const ctx = stackContext({ cwd: root, env: { ...process.env, CORE_DB_URL: 'postgresql://core_migrator:hidden@127.0.0.1:5432/app' }, spawn });
  return { recorded, writes, migrate: () => migrateDatabase(ctx, loadDatabase(root), { execute: true }) };
}

for (const host of [true, false]) {
  test(`eighty pending files cost one start of ${host ? 'the psql of this computer' : 'a throwaway client container'}`, async (t) => {
    const { recorded, writes, migrate } = world(t, { host });
    assert.equal((await migrate()).ok, true);
    assert.deepEqual(writes, [host ? 'psql' : 'docker']);
    assert.deepEqual(recorded, Array.from({ length: MANY }, (_, index) => nameAt(index).slice(0, 14)));
  });
}

test('a red file in the middle keeps the ones before it, stops there and is named with its own line; the next run begins at it', async (t) => {
  const { recorded, writes, migrate } = world(t, { red: 40 });
  await assert.rejects(migrate(), (error: Error & { code?: string }) => {
    assert.equal(error.code, 'DB_CLI_FAILED');
    assert.match(error.message, /psql failed in 20261101000040_step-40\.sql, line 2 \(40 before it applied and recorded\): ERROR: {2}relation "missing" does not exist/u);
    assert.doesNotMatch(error.message, /hidden|transactions\.sql/u);
    return true;
  });
  assert.equal(recorded.length, 40);
  await assert.rejects(migrate(), /in 20261101000040_step-40\.sql, line 2: /u);
  assert.deepEqual([recorded.length, writes.length], [40, 2]);
});

test('each transaction has a connection of its own, its file as it stands, and lines that lead back to that file', () => {
  const mark = Buffer.from([0xef, 0xbb, 0xbf]);
  const files = [Buffer.concat([mark, Buffer.from('select 1')]), Buffer.from('-- two\r\nselect 2;\r\nselect 3;\r\n')];
  const script = psqlScript(files.map((file, index) => ({ name: `${String(index)}.sql`, before: ['set local role "core_owner"'], file, after: ['select \'kept\''] })));
  const lines = script.text.toString('utf8').split('\n');
  assert.equal(lines.filter((line) => line === '\\connect').length, 1, 'psql is already connected for the first');
  assert.ok(!script.text.includes(mark));
  assert.ok(script.text.includes(files[1] as Buffer));
  const lineOf = (text: string): number => lines.findIndex((line) => line.startsWith(text)) + 1;
  assert.deepEqual(script.placeOf(lineOf('select 1')), { name: '0.sql', line: 1 });
  assert.deepEqual(script.placeOf(lineOf('select 3')), { name: '1.sql', line: 3 });
  assert.deepEqual(script.placeOf(lines.lastIndexOf('commit;') + 1), { name: '1.sql' }, 'an error at the commit has no line of the file');
  assert.equal(script.placeOf(0), undefined);
});

test('a client that ends without a commit and without an error is no success', async (t) => {
  const root = mkdtemp(t, 'hfs-one-client-silent-');
  fs.mkdirSync(path.join(root, 'db', 'migrations', 'core'), { recursive: true });
  fs.writeFileSync(path.join(root, 'hfs.json'), JSON.stringify({ hfs: 3, kind: 'app', project: 'proof', databases: { core: { schema: 'public', apps: ['api'] } } }));
  fs.writeFileSync(path.join(root, 'db', 'migrations', 'core', nameAt(0)), 'select 1; /* never closed\n');
  const spawn = ((_command: string, args: readonly string[]): RunResult => ({ status: 0, stdout: String(args.at(-1)).includes('to_regclass') ? '[{"present":false}]' : '[]', stderr: '' }) as RunResult) as unknown as Spawn;
  const ctx = stackContext({ cwd: root, env: { CORE_DB_URL: 'postgresql://core_migrator@127.0.0.1:5432/app' }, spawn });
  await assert.rejects(migrateDatabase(ctx, loadDatabase(root), { execute: true }), /in 20261101000000_step-0\.sql: the script ended before its commit/u);
});
