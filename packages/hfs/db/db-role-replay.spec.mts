import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { replaySql, withReplayFile } from './role-replay.mjs';
import { databasesOf } from '../runtime/scripts/hfs/database/databases.mjs';

const file = '20260101120000_baseline.sql';
const alter = 'alter role shop_app login noinherit nocreatedb nocreaterole;';
const sql = [
  '-- migration', 'do $$', 'begin',
  "    if not exists (select 1 from pg_catalog.pg_roles where rolname = 'shop_app') then",
  '        create role shop_app login noinherit nosuperuser nobypassrls nocreatedb nocreaterole;',
  '    end if;', 'end;', '$$;', '', '-- attributes', alter, 'create table items(id integer);',
].join('\n');
function scope(text: string) {
  const sha256 = createHash('sha256').update(text).digest('hex');
  return databasesOf({ databases: { shop: { schema: 'shop', apps: ['api'], bootstrapRoleReplay: { file, sha256 } } } })[0]!;
}
test('a checked replay retains the historical guard and the following migration', () => {
  const out = replaySql(scope(sql), file, Buffer.from(sql));
  assert.equal(out.split('do $verify_bootstrap$')[0], sql.split(alter)[0]);
  assert.ok(out.endsWith('create table items(id integer);'));
  assert.doesNotMatch(out, /alter role/u);
  for (const flag of ['rolinherit', 'rolcreatedb', 'rolcreaterole', 'rolsuper', 'rolbypassrls', 'rolreplication']) assert.ok(out.includes('not ' + flag));
  assert.match(out, /rolcanlogin/u);
  assert.match(out, /raise exception 'DB_ROLE_REPLAY_MISMATCH/u);
  assert.equal(replaySql(scope(sql), 'other.sql', Buffer.from(sql)), sql);
});
test('a changed hash, active prefix, repeated statement, other role or attribute cannot pass as a role check', () => {
  assert.throws(() => replaySql(scope(sql), file, Buffer.from(sql + '\n')), /original migration/u);
  for (const text of ['select 1;\n' + sql, sql + '\n' + alter, sql.replaceAll('shop_app', 'other'), sql.replace(alter, alter.replace('nocreatedb', 'createdb'))]) {
    assert.throws(() => replaySql(scope(text), file, Buffer.from(text)), /original migration/u);
  }
});
test('a failed transaction receives the same input as drift and leaves the original alone', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'role-replay-spec-'));
  const source = path.join(dir, file);
  fs.writeFileSync(source, sql);
  let copy = '';
  try {
    assert.throws(() => withReplayFile(scope(sql), source, input => {
      copy = input;
      assert.notEqual(copy, source);
      assert.equal(fs.readFileSync(copy, 'utf8'), replaySql(scope(sql), file, Buffer.from(sql)));
      throw new Error('transaction failed');
    }), /transaction failed/u);
    assert.equal(fs.existsSync(copy), false);
    assert.equal(fs.readFileSync(source, 'utf8'), sql);
  } finally {
    fs.unlinkSync(source);
    fs.rmdirSync(dir);
  }
});
