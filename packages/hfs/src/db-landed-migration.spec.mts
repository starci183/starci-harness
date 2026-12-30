// A migration already on the base branch is immutable (`db-migration-shape`), so its dynamic-DDL and key-shape findings are known items while it stays
// byte-identical there; a changed one, a new one and a repository without a base keep blocking.
import test from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { mkdtemp } from './helpers/tmpdir.mjs';
import { defaultGit } from '../runtime/scripts/hfs/rules/database-migrations.mjs';
import { LANDED_KNOWN_CODES, landedBase, withLandedMigrationsKnown } from '../runtime/scripts/hfs/rules/database-landed.mjs';
import { gateVerdict } from '../runtime/scripts/hfs/gate-verdict.mjs';

const LANDED = 'db/migrations/20261110101300_identity-sessions-package.sql';
const NEW = 'db/migrations/20261111000000_drop-old-doors.sql';
const KEY = { code: 'DB_PRIMARY_KEY_SHAPE', level: 'error', path: '', message: 'table public.demo has no id uuid key' };
const SESSIONS_SQL = [
  'do $$',
  'declare old_fk text;',
  'begin',
  "  select conname into old_fk from pg_constraint where conrelid = 'public.identity_refresh_tokens'::regclass and contype = 'f' limit 1;",
  "  if old_fk is not null then execute format('ALTER TABLE public.identity_refresh_tokens DROP CONSTRAINT %I', old_fk); end if;",
  'end $$;',
  '',
].join('\n');
const DYNAMIC = { code: 'DB_DYNAMIC_DDL', level: 'error', path: LANDED, message: `${LANDED}:5 DO block runs dynamic SQL` };

const run = (root: string, ...args: string[]) => execFileSync('git', args, { cwd: root, stdio: 'pipe' }).toString();

/** An app root that is a git repository: `files` committed on main, then a branch `work` checked out with `edits` applied (null deletes). */
function app(t: TestContext, files: Record<string, string>, edits: Record<string, string | null> = {}, { main = true }: { main?: boolean } = {}): string {
  const root = mkdtemp(t, 'hfs-db-landed-');
  const write = (file: string, text: string | null) => {
    const target = path.join(root, file);
    if (text === null) { fs.rmSync(target); return; }
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, text);
  };
  run(root, 'init', '-q', '-b', main ? 'main' : 'trunk');
  for (const [file, text] of Object.entries(files)) write(file, text);
  run(root, 'add', '-A');
  run(root, '-c', 'user.email=spec@example.test', '-c', 'user.name=spec', 'commit', '-qm', 'base');
  run(root, 'switch', '-qc', 'work');
  for (const [file, text] of Object.entries(edits)) write(file, text);
  return root;
}

test('the dynamic DDL and the key shape of a landed migration are known items, the gate stays green', (t) => {
  const root = app(t, { [LANDED]: SESSIONS_SQL });
  const findings = [DYNAMIC, { ...KEY, path: LANDED }, { code: 'DB_MIGRATION_SHAPE', level: 'error', path: LANDED, message: 'other' }];
  const judged: Array<(typeof findings)[number] & { landed?: string }> = withLandedMigrationsKnown(findings, { repoRoot: root });
  const known = judged.filter((finding) => finding.level === 'info');
  assert.equal(known.length, 2);
  assert.ok(known.every((finding) => LANDED_KNOWN_CODES.has(finding.code) && finding.landed === 'main' && /known: .* is on main unchanged and immutable \(`db-migration-shape`\)/u.test(finding.message)));
  assert.deepEqual(judged.filter((finding) => finding.level === 'error').map((finding) => finding.code), ['DB_MIGRATION_SHAPE'], 'only the codes a rewrite would clear are known');
  assert.equal(gateVerdict(judged.filter((finding) => finding.level === 'error' && finding.code !== 'DB_MIGRATION_SHAPE')).pass, true);
});

test('the same file changed on the branch, a new file, and a repository with no base keep blocking', (t) => {
  const changed = app(t, { [LANDED]: SESSIONS_SQL }, { [LANDED]: `${SESSIONS_SQL}-- edited\n` });
  assert.ok(withLandedMigrationsKnown([DYNAMIC, { ...KEY, path: LANDED }], { repoRoot: changed }).every((finding) => finding.level === 'error'));
  const fresh = app(t, { 'README.md': 'app\n' }, { [NEW]: SESSIONS_SQL });
  assert.ok(withLandedMigrationsKnown([{ ...DYNAMIC, path: NEW }, { ...KEY, path: NEW }], { repoRoot: fresh }).every((finding) => finding.level === 'error'));
  const unbased = app(t, { [LANDED]: SESSIONS_SQL }, {}, { main: false });
  assert.equal(landedBase(unbased), null);
  assert.ok(withLandedMigrationsKnown([DYNAMIC], { repoRoot: unbased }).every((finding) => finding.level === 'error'));
  assert.deepEqual(withLandedMigrationsKnown([{ code: 'DB_RLS_REQUIRED', level: 'error', path: LANDED, message: 'm' }], { repoRoot: unbased }).map((finding) => finding.level), ['error'], 'no landable finding reads no git');
});

test('a named base is the ref the landed file is compared with', (t) => {
  const root = app(t, { [LANDED]: SESSIONS_SQL }, {}, { main: false });
  assert.deepEqual(landedBase(root, 'trunk')?.ref, 'trunk');
  const input: Array<{ code: string; level: string; path: string; message?: string; landed?: string }> = [DYNAMIC, { code: 'DB_DYNAMIC_DDL', level: 'warning', path: LANDED }];
  const judged = withLandedMigrationsKnown(input, { repoRoot: root, base: 'trunk', git: defaultGit });
  assert.deepEqual(judged.map((finding) => [finding.level, finding.landed]), [['info', 'trunk'], ['warning', undefined]]);
  assert.match(String(judged[0]?.message), /^db\/migrations\/.+ DO block runs dynamic SQL \(known: /u);
  assert.match(String(withLandedMigrationsKnown([{ ...DYNAMIC, message: undefined }], { repoRoot: root, base: 'trunk' })[0]?.message), /^ \(known: /u);
});
