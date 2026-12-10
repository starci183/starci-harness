import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { dbRestampMain } from '../runtime/scripts/hfs/db-restamp-verb.mjs';
import type { DbOperation } from '../runtime/scripts/hfs/db-baseline-verb.mjs';

// The one database these proofs declare: its chain is db/migrations/core/ and its archive db/migrations/core/archive/.
const MIGRATIONS_DIR = 'db/migrations/core';
const MIGRATIONS_ARCHIVE_DIR = `${MIGRATIONS_DIR}/archive`;
const DATABASES = { core: { schema: 'public', apps: ['api'] } };
const made: string[] = [];
const first = '20260101000000';
const second = '20260102000000';
const next = '20260104000000';
const last = '20260105000000';
const start = `${MIGRATIONS_DIR}/${first}_start.sql`;
const follow = `${MIGRATIONS_DIR}/${second}_follow.sql`;
const unchanged = `${MIGRATIONS_DIR}/20260106000000_unchanged.sql`;
const archives = {
  [`${MIGRATIONS_ARCHIVE_DIR}/legacy-schema.sql`]: 'create table public.legacy(id integer);\r\n',
  [`${MIGRATIONS_ARCHIVE_DIR}/old setup.sql`]: 'select 1;\n',
  [`${MIGRATIONS_ARCHIVE_DIR}/20260230000000_invalid.sql`]: 'select 3;\n',
  [`${MIGRATIONS_ARCHIVE_DIR}/${next}_retired.sql`]: 'select 4;\n',
};

test.after(() => {
  for (const root of made) {
    assert.ok(path.basename(root).startsWith('hfs-db-restamp-active-'));
    fs.rmSync(root, { recursive: true, force: true });
  }
});

function fixture(edition: string, contents: Record<string, string>, map: string) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-db-restamp-active-'));
  made.push(root);
  const files = { 'hfs.json': JSON.stringify({ kind: 'app', edition, databases: DATABASES }), 'restamp.yaml': map, ...archives, ...contents };
  for (const [file, text] of Object.entries(files)) {
    const target = path.join(root, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, text);
  }
  return root;
}

function io(root: string) {
  const out: string[] = [];
  const err: string[] = [];
  const calls: string[][] = [];
  return { out, err, calls, ports: {
    cwd: root,
    stdout: (text: string) => out.push(text),
    stderr: (text: string) => err.push(text),
    runPostgres: (cwd: string, op: DbOperation) => {
      assert.equal(cwd, root);
      calls.push(op.kind === 'query' ? ['db', 'query', op.sql] : op.kind === 'dump' ? ['db', 'dump'] : ['migration', 'repair', op.stamp, '--status', op.status]);
      return { status: 0, stdout: '' };
    },
  } };
}

function snapshot(root: string) {
  return Object.fromEntries((fs.readdirSync(root, { recursive: true }) as string[])
    .filter((file) => fs.statSync(path.join(root, file)).isFile()).sort()
    .map((file) => [file.replaceAll('\\', '/'), fs.readFileSync(path.join(root, file))]));
}

for (const edition of ['lite'] as const) {
  test(`app db restamp ${edition}: legacy archives stay untouched while only mapped active migrations preview and apply`, () => {
    const active = { [start]: 'select 10;\n', [follow]: 'select 20;\n', [unchanged]: 'select 30;\n' };
    const root = fixture(edition, active, `"${first}": "${next}"\n"${second}": "${last}"\n`);
    const before = snapshot(root);
    const archived = snapshot(path.join(root, MIGRATIONS_ARCHIVE_DIR));
    const preview = io(root);
    assert.equal(dbRestampMain(['--map', 'restamp.yaml'], preview.ports), 0, preview.err.join(''));
    assert.deepEqual(preview.err, []);
    assert.deepEqual(preview.calls, []);
    assert.deepEqual(preview.out.slice(0, 3), [
      'preview restamp 2 migrations\n',
      `${start} -> ${MIGRATIONS_DIR}/${next}_start.sql\n`,
      `${follow} -> ${MIGRATIONS_DIR}/${last}_follow.sql\n`,
    ]);
    assert.equal(preview.out.filter((line) => line.includes(' -> ')).length, 2);
    assert.deepEqual(snapshot(root), before);

    const apply = io(root);
    assert.equal(dbRestampMain(['--map', 'restamp.yaml', '--execute'], apply.ports), 0, apply.err.join(''));
    assert.deepEqual(apply.calls, [
      ['migration', 'repair', first, '--status', 'reverted'],
      ['migration', 'repair', next, '--status', 'applied'],
      ['migration', 'repair', second, '--status', 'reverted'],
      ['migration', 'repair', last, '--status', 'applied'],
    ]);
    const expected = { ...before };
    delete expected[start];
    delete expected[follow];
    expected[`${MIGRATIONS_DIR}/${next}_start.sql`] = Buffer.from(`-- starci:restamp ${first} ${next}\n${active[start]}`);
    expected[`${MIGRATIONS_DIR}/${last}_follow.sql`] = Buffer.from(`-- starci:restamp ${second} ${last}\n${active[follow]}`);
    assert.deepEqual(snapshot(root), expected);
    assert.deepEqual(snapshot(path.join(root, MIGRATIONS_ARCHIVE_DIR)), archived);
  });

  test(`app db restamp ${edition}: archived versions do not reserve the next free active version`, () => {
    const keep = `${MIGRATIONS_DIR}/${first}_alpha.sql`;
    const move = `${MIGRATIONS_DIR}/${first}_beta.sql`;
    const free = '20260101000001';
    const root = fixture(edition, {
      [keep]: 'select 10;\n', [move]: 'select 20;\n',
      [`${MIGRATIONS_ARCHIVE_DIR}/${free}_retired.sql`]: 'select 30;\n',
    }, `"${first}":\n  file: beta\n  applied: false\n`);
    const archived = snapshot(path.join(root, MIGRATIONS_ARCHIVE_DIR));
    const apply = io(root);
    assert.equal(dbRestampMain(['--map', 'restamp.yaml', '--execute'], apply.ports), 0, apply.err.join(''));
    assert.deepEqual(apply.calls, []);
    assert.deepEqual(apply.out, ['apply restamp 1 migrations\n', `${move} -> ${MIGRATIONS_DIR}/${free}_beta.sql\n`]);
    assert.equal(fs.existsSync(path.join(root, move)), false);
    assert.equal(fs.readFileSync(path.join(root, MIGRATIONS_DIR, `${free}_beta.sql`), 'utf8'), `-- starci:restamp ${first} ${free}\nselect 20;\n`);
    assert.equal(fs.readFileSync(path.join(root, keep), 'utf8'), 'select 10;\n');
    assert.deepEqual(snapshot(path.join(root, MIGRATIONS_ARCHIVE_DIR)), archived);
  });

  test(`app db restamp ${edition}: missing or invalid active stamps and malformed active names still refuse before effects`, () => {
    for (const name of ['legacy-name.sql', '20260230000000_invalid.sql', `${second}_bad_name.sql`]) {
      const root = fixture(edition, { [start]: 'select 10;\n', [`${MIGRATIONS_DIR}/${name}`]: 'select 20;\n' }, `"${first}": "${next}"\n`);
      const before = snapshot(root);
      for (const flags of [[], ['--execute']]) {
        const refused = io(root);
        assert.equal(dbRestampMain(['--map', 'restamp.yaml', ...flags], refused.ports), 2, name);
        assert.ok(refused.err.join('').includes(`migration filenames break their chain rules:\n  ${MIGRATIONS_DIR}/${name}: `), name);
        assert.match(refused.err.join(''), /\(R213\)\n$/);
        assert.deepEqual(refused.out, []);
        assert.deepEqual(refused.calls, []);
        assert.deepEqual(snapshot(root), before);
      }
    }
  });
}
