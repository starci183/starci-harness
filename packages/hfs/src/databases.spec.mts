/** The databases an app names in hfs.json (BE-PERSISTENCE-27, R454): the shape, the folder layout, the env keys of each listed app and the choice of one database by the db verbs. */
// proves: DB_DATABASES_MISSING
// proves: DB_MIGRATIONS_LAYOUT
// proves: DB_MIGRATIONS_MISSING
// proves: DB_ENV_KEY_MISSING
// proves: DB_ENV_KEY_UNDOCUMENTED
// proves: DB_LEGACY_PRIMARY
import test from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { chooseDatabase, databaseScope, databasesOf, databasesShapeProblems } from '../runtime/scripts/hfs/databases.mjs';
import { databasesFindings } from '../runtime/scripts/hfs/rules/databases.mjs';
import { mkdtemp } from './helpers/tmpdir.mjs';

const KEYS = ['URL', 'SCHEMA', 'POOL_MAX', 'ACQUIRE_TIMEOUT'];
const HFS = { databases: { core: { schema: 'public', apps: ['api'] } } };

/** The stack declaring `api` with the given env keys, for dev. */
const stacks = (keys: string[]): string => `environments:\n  dev:\n    local:\n      processes:\n        - name: api\n          env:\n${keys.map((key) => `            ${key}: x`).join('\n')}\n`;
const keysMd = (keys: string[]): string => `| Key | Consumer |\n| --- | --- |\n${keys.map((key) => `| \`${key}\` | api |`).join('\n')}\n`;
const CORE = KEYS.map((key) => `CORE_DB_${key}`);

function app(t: TestContext, files: Record<string, string>): { repoRoot: string; all: string[] } {
  const repoRoot = mkdtemp(t, 'starci-databases-');
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(repoRoot, file)), { recursive: true });
    fs.writeFileSync(path.join(repoRoot, file), text);
  }
  return { repoRoot, all: Object.keys(files).sort() };
}
const judge = (root: { repoRoot: string; all: string[] }, hfs: unknown = HFS) => {
  const databases = databasesOf(hfs);
  return databasesFindings({ repoRoot: root.repoRoot, files: root.all, repo: { databases, declaredSides: ['be'] } }).map((finding) => finding.code);
};
const GOOD = (): Record<string, string> => ({
  'hfs.json': JSON.stringify(HFS), 'db/migrations/core/20260101000000_baseline.sql': 'select 1;\n',
  '.starcistacks/application-stacks.yaml': stacks(CORE), '.starcistacks/dev/runtime/env/KEYS.md': keysMd(CORE),
});

test('the scope of a database derives its keys, folders and ledger from its name', () => {
  const scope = databaseScope({ name: 'licensing', schema: 'licensing', apps: ['license'] });
  assert.equal(scope.keys.url, 'LICENSING_DB_URL');
  assert.equal(scope.keys.acquireTimeout, 'LICENSING_DB_ACQUIRE_TIMEOUT');
  assert.equal(scope.migrationsDir, 'db/migrations/licensing');
  assert.equal(scope.archiveDir, 'db/migrations/licensing/archive');
  assert.equal(scope.ledger, 'starci_migrations."licensing"');
});

test('the databases block is judged: names, schema and apps', () => {
  assert.deepEqual(databasesShapeProblems(HFS.databases, new Set(['api']), true), []);
  assert.ok(databasesShapeProblems({ Core: { schema: 'public', apps: ['api'] } }, new Set(['api']), true).length > 0);
  assert.ok(databasesShapeProblems({ core: { schema: 'public', apps: ['ghost'] } }, new Set(['api']), true).length > 0);
  assert.ok(databasesShapeProblems({ core: { apps: ['api'] } }, new Set(['api']), true).length > 0);
});

test('chooseDatabase refuses none, several without a name and an unknown name, with a fix', () => {
  const one = databasesOf(HFS);
  assert.equal(chooseDatabase([]).problem?.code, 'DB_DATABASES_UNDECLARED');
  assert.match(chooseDatabase([]).problem?.message ?? '', /"databases"/u);
  assert.equal(chooseDatabase(one).database?.name, 'core');
  const two = databasesOf({ databases: { ...HFS.databases, launch: { schema: 'launch', apps: ['api'] } } });
  assert.equal(chooseDatabase(two).problem?.code, 'DB_DATABASE_REQUIRED');
  assert.equal(chooseDatabase(two, 'launch').database?.schema, 'launch');
  assert.equal(chooseDatabase(two, 'nope').problem?.code, 'DB_DATABASE_UNKNOWN');
});

test('a complete app is green', (t) => assert.deepEqual(judge(app(t, GOOD())), []));

test('a back end that keeps db/ without databases is DB_DATABASES_MISSING', (t) => {
  const files = GOOD();
  const root = app(t, files);
  assert.deepEqual(judge(root, {}), ['DB_DATABASES_MISSING']);
});

test('a flat migration is DB_MIGRATIONS_LAYOUT and a declared database without one is DB_MIGRATIONS_MISSING', (t) => {
  const flat = GOOD();
  flat['db/migrations/20260102000000_x.sql'] = 'select 1;\n';
  assert.deepEqual(judge(app(t, flat)), ['DB_MIGRATIONS_LAYOUT']);
  const bare = GOOD();
  delete bare['db/migrations/core/20260101000000_baseline.sql'];
  bare['db/keep.txt'] = '';
  assert.ok(judge(app(t, bare)).includes('DB_MIGRATIONS_MISSING'));
});

test('a listed app lacking a key is DB_ENV_KEY_MISSING; a key absent from KEYS.md is DB_ENV_KEY_UNDOCUMENTED', (t) => {
  const missing = GOOD();
  missing['.starcistacks/application-stacks.yaml'] = stacks(CORE.slice(0, 3));
  assert.ok(judge(app(t, missing)).includes('DB_ENV_KEY_MISSING'));
  const undocumented = GOOD();
  undocumented['.starcistacks/dev/runtime/env/KEYS.md'] = keysMd(CORE.slice(0, 3));
  assert.ok(judge(app(t, undocumented)).includes('DB_ENV_KEY_UNDOCUMENTED'));
});

test('a PRIMARY_DB_* key anywhere is DB_LEGACY_PRIMARY', (t) => {
  const legacy = GOOD();
  legacy['.starcistacks/dev/runtime/env/KEYS.md'] = `${keysMd(CORE)}| \`PRIMARY_DB_URL\` | api |\n`;
  assert.ok(judge(app(t, legacy)).includes('DB_LEGACY_PRIMARY'));
});
