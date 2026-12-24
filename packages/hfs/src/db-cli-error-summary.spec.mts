// The failure message of a psql run (db/postgres.mts pgErrorSummary): the ERROR lines with their DETAIL, HINT and LINE lines, never the harmless NOTICE
// that psql prints first (nivoos v0.0.26: `starci app db migrate` said only `NOTICE: schema "starci_migrations" already exists, skipping`).
import test from 'node:test';
import assert from 'node:assert/strict';
import { dbTarget, pgErrorSummary, psqlTransaction } from '../db/postgres.mjs';
import { stackContext } from '../stack/context.mjs';
import type { Spawn } from '../stack/context.mjs';

const NOTICE = 'psql:db/migrations/launch/20261211180000_launch-jobs.sql:1: NOTICE:  schema "starci_migrations" already exists, skipping';
const ERROR = 'psql:db/migrations/launch/20261211180000_launch-jobs.sql:7: ERROR:  permission denied for schema public';
const CARET = '                                        ^';

function failWith(stderr: string): Error {
  const spawn = (() => ({ status: 3, stdout: '', stderr })) as unknown as Spawn;
  const ctx = stackContext({ cwd: '.', env: { DATABASE_URL: 'postgresql://migrate:s3cret@db:5432/app' }, spawn });
  try { psqlTransaction(ctx, dbTarget(ctx, 'DATABASE_URL'), [{ sql: 'select 1' }]); } catch (error) { return error as Error; }
  throw new Error('psql did not fail');
}

test('a failed psql reports the ERROR line, not the NOTICE before it', () => {
  const error = failWith(`${NOTICE}\n${ERROR}\nLINE 1: create table public.queue (\n${CARET}\n`);
  assert.match(error.message, /DB_CLI_FAILED|psql failed/u);
  assert.match(error.message, /ERROR: {2}permission denied for schema public/u);
  assert.match(error.message, /LINE 1: create table public\.queue/u);
  assert.doesNotMatch(error.message, /NOTICE/u);
  assert.doesNotMatch(error.message, /s3cret/u);
});

test('DETAIL and HINT lines follow their ERROR; WARNING lines are dropped', () => {
  const summary = pgErrorSummary(`WARNING:  something\nERROR:  duplicate key value violates unique constraint "x"\nDETAIL:  Key (id)=(1) already exists.\nHINT:  use another id\nNOTICE:  after\n`);
  assert.equal(summary, 'ERROR:  duplicate key value violates unique constraint "x" | DETAIL:  Key (id)=(1) already exists. | HINT:  use another id');
});

test('every ERROR of the output is kept', () => {
  assert.equal(pgErrorSummary('ERROR:  one\nNOTICE:  mid\nERROR:  two\n'), 'ERROR:  one | ERROR:  two');
});

test('without an ERROR line it falls back to the first line that is no NOTICE', () => {
  assert.equal(pgErrorSummary('psql: error: connection to server at "db" failed: refused\n'), 'psql: error: connection to server at "db" failed: refused');
  assert.equal(pgErrorSummary('NOTICE:  a\nsomething odd\n'), 'something odd');
  assert.equal(pgErrorSummary('NOTICE:  only\n'), 'NOTICE:  only');
  assert.equal(pgErrorSummary(''), '');
});
