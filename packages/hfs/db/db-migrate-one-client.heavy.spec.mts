// proves: DB_CLI_FAILED
// `db migrate --execute` on a real PostgreSQL (a scratch container), through the client this computer has: the chain runs as one psql script, a red file in the middle is rolled
// back whole while the ones before it stay applied and recorded, and the next run begins at it. Without a Docker daemon there is no database to prove it on and the spec ends.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { loadDatabase, migrateDatabase } from './migrate.mjs';
import { stackContext } from '../stack/context.mjs';
import type { Spawn } from '../stack/context.mjs';
import { mkdtemp } from '../test/helpers/tmpdir.mjs';
import { scriptOf } from '../test/helpers/psql-script-double.mjs';

const DOCKER = spawnSync('docker', ['version', '--format', '{{.Server.Version}}'], { encoding: 'utf8' }).status === 0;
const FILES = {
  '20261101000000_first.sql': '-- a setting and a temporary table of one migration never reach the next\nset statement_timeout to \'7s\';\ncreate temporary table held (id int);\ncreate table orders (id int);\n',
  // No semicolon and no newline at its end, as psql accepts it from a file.
  '20261101000001_second.sql': 'create temporary table held (id int);\ncreate table kept as select current_setting(\'statement_timeout\') as timeout, current_user as owner',
  '20261101000002_red.sql': 'create table half (id int);\ninsert into missing values (1);\n',
  '20261101000003_last.sql': 'create table last (id int);\n',
};

function docker(...args: string[]): string {
  const run = spawnSync('docker', args, { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  return run.stdout.trim();
}

test('a chain runs in one client, each file whole or not at all', { skip: !DOCKER }, async (t) => {
  const name = `starci-oneclient-${String(process.pid)}`;
  docker('run', '-d', '--rm', '--name', name, '-e', 'POSTGRES_PASSWORD=spec', '-p', '127.0.0.1::5432', 'postgres:17-alpine');
  t.after(() => { spawnSync('docker', ['rm', '-f', '-v', name]); });
  const psql = (sql: string): string => docker('exec', name, 'psql', '-h', '127.0.0.1', '-U', 'postgres', '-X', '-q', '-v', 'ON_ERROR_STOP=1', '-Atc', sql);
  for (let attempt = 0; spawnSync('docker', ['exec', name, 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres']).status !== 0; attempt += 1) {
    assert.ok(attempt < 90, 'the scratch database accepted no connection');
    await new Promise((resolve) => { setTimeout(resolve, 1000); });
  }
  psql("create role core_owner; create role core_migrator login password 'spec'; grant core_owner to core_migrator; grant create on schema public to core_owner; grant create on database postgres to core_owner");

  const root = mkdtemp(t, 'hfs-one-client-real-');
  const chain = path.join(root, 'db', 'migrations', 'core');
  fs.mkdirSync(chain, { recursive: true });
  fs.writeFileSync(path.join(root, 'hfs.json'), JSON.stringify({ hfs: 3, kind: 'app', project: 'proof', databases: { core: { schema: 'public', apps: ['api'] } } }));
  for (const [file, sql] of Object.entries(FILES)) fs.writeFileSync(path.join(chain, file), sql);

  let scripts = 0;
  const real = stackContext({ cwd: root, env: process.env }).spawn;
  const spawn = ((command: string, args: readonly string[], options) => {
    const mounted = args.find((arg) => arg.startsWith('type=bind,source='))?.replace(/^type=bind,source=(.*),target=.*$/u, '$1');
    const run = real(command, args, options);
    if (run.error === undefined && scriptOf(mounted === undefined ? args : ['-f', mounted]) !== undefined) scripts += 1;
    return run;
  }) as Spawn;
  const port = /:(\d+)\s*$/mu.exec(docker('port', name, '5432/tcp').split('\n')[0] ?? '')?.[1];
  const ctx = stackContext({ cwd: root, env: { ...process.env, CORE_DB_URL: `postgresql://core_migrator:spec@127.0.0.1:${String(port)}/postgres` }, spawn });
  const migrate = () => migrateDatabase(ctx, loadDatabase(root), { execute: true });
  const recorded = () => psql('select string_agg(version, \',\' order by version) from starci_migrations."core"');

  await assert.rejects(migrate(), /psql failed in 20261101000002_red\.sql, line 2 \(2 before it applied and recorded\): ERROR: {2}relation "missing" does not exist/u);
  assert.equal(scripts, 1);
  assert.equal(recorded(), '20261101000000,20261101000001');
  assert.equal(psql("select to_regclass('public.half') is null and to_regclass('public.last') is null"), 't', 'the red file left nothing');
  assert.equal(psql('select timeout, owner from kept'), '0|core_owner');

  // An open comment that the next file would close: neither of the two is applied, and the one at fault is named.
  fs.writeFileSync(path.join(chain, '20261101000002_red.sql'), 'create table half (id int);\n/* never closed\n');
  fs.writeFileSync(path.join(chain, '20261101000003_last.sql'), '-- this line closes it */\ncreate table last (id int);\n');
  await assert.rejects(migrate(), /psql failed in 20261101000002_red\.sql: ERROR: {2}the file ends inside an open comment or quote/u);
  assert.equal(recorded(), '20261101000000,20261101000001');
  assert.equal(psql("select to_regclass('public.half') is null and to_regclass('public.last') is null"), 't', 'nothing of either file stays');

  fs.writeFileSync(path.join(chain, '20261101000002_red.sql'), 'create table half (id int);\n');
  assert.equal((await migrate()).ok, true);
  assert.equal(scripts, 3);
  assert.equal(recorded().split(',').length, 4);
});
