// proves: HFS_CHECK_CACHE_FORGED
// proves: HFS_CHECK_CACHE_FORGED
// proves: HFS_CHECK_CACHE_STALE
// proves: HFS_CHECK_CACHE_STALE
// proves: HFS_CHECK_CACHE_MISSING
// proves: HFS_CHECK_CACHE_MISSING
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createDiskSession } from './session.mjs';
import { silentProgress } from './progress.mjs';
import { resolveTrust, FORGED, STALE, MISSING } from './trust.mjs';
import { git } from './git.mjs';
import { gateVerdict } from '../runtime/scripts/hfs/gate-verdict.mjs';
import type { CheckSession } from './types.mjs';

const PORTABLE = { parts: [{ name: 'hfs', sha256: 'h1' }], portable: true, localReasons: [] };
const CI = { CI: 'true', GITHUB_EVENT_NAME: 'pull_request', GITHUB_BASE_REF: 'main' };

function app(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-check-cache-'));
  fs.writeFileSync(path.join(root, 'a.ts'), 'bad;;\n');
  git(root, ['init', '-q', '-b', 'main']);
  return root;
}

function commit(root: string): string {
  git(root, ['add', '-A']);
  git(root, ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'c']);
  return git(root, ['rev-parse', 'HEAD']).stdout.trim();
}

/** A step that keeps records, standing for any: a text with `;;` is its finding. */
function judge(session: CheckSession, root: string, tracked: readonly string[]): void {
  session.replace('check/types', tracked.map((file) => ({ path: file, step: 'tsc', hash: session.index.hashOf(file) ?? '', findings: fs.readFileSync(path.join(root, file), 'utf8').includes(';;') ? [{ path: file, line: 1, column: 1, rule: 'TS_DIAGNOSTIC', message: `${file} is wrong` }] : [] })));
}

/** A host run that commits the cache of `a.ts`, then a branch from it. */
async function seeded(root: string, tracked: string[]): Promise<string> {
  const host = createDiskSession({ root, tracked, env: {}, progress: silentProgress, journalRoot: false, fingerprint: PORTABLE });
  judge(host, root, tracked);
  host.flush();
  const base = commit(root);
  git(root, ['checkout', '-q', '-b', 'change']);
  git(root, ['update-ref', 'refs/remotes/origin/main', base]);
  return base;
}

async function ciRun(root: string, tracked: string[]) {
  const trust = resolveTrust({ root, env: CI });
  const ci = createDiskSession({ root, tracked, env: CI, progress: silentProgress, fingerprint: PORTABLE, trust });
  judge(ci, root, tracked);
  ci.flush();
  return ci.verdicts();
}

test(`HFS_CHECK_CACHE_FORGED@ violating: a record that matches the tree with its findings deleted by hand is an error finding`, async (t) => {
  const root = app();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  await seeded(root, ['a.ts']);
  const file = path.join(root, '.starcistacks/cache/check/types/root.jsonl');
  const forged = fs.readFileSync(file, 'utf8').replace(/"findings":\[\{.*?\}\]/u, '"findings":[]');
  assert.notEqual(forged, fs.readFileSync(file, 'utf8'));
  fs.writeFileSync(file, forged);
  commit(root);
  const verdicts = await ciRun(root, ['a.ts']);
  assert.deepEqual(verdicts.map((verdict) => verdict.code), [FORGED]);
  assert.equal(gateVerdict([{ code: FORGED }]).pass, false, 'a single forged record turns the gate red');
});

test(`HFS_CHECK_CACHE_FORGED@ passing: the honest committed cache gives no verdict`, async (t) => {
  const root = app();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  await seeded(root, ['a.ts']);
  assert.deepEqual(await ciRun(root, ['a.ts']), []);
});

test(`HFS_CHECK_CACHE_STALE@ violating: a changed file with no current committed record warns`, async (t) => {
  const root = app();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  await seeded(root, ['a.ts']);
  fs.writeFileSync(path.join(root, 'a.ts'), 'worse;;\n');
  commit(root);
  const verdicts = await ciRun(root, ['a.ts']);
  assert.deepEqual(verdicts.map((verdict) => [verdict.code, verdict.level, verdict.path]), [[STALE, 'warning', 'a.ts']]);
});

test(`HFS_CHECK_CACHE_MISSING@ violating: a change that commits no cache warns once and the run stays correct`, async (t) => {
  const root = app();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const base = commit(root);
  git(root, ['checkout', '-q', '-b', 'change']);
  git(root, ['update-ref', 'refs/remotes/origin/main', base]);
  const verdicts = await ciRun(root, ['a.ts']);
  assert.deepEqual(verdicts.map((verdict) => [verdict.code, verdict.level]), [[MISSING, 'warning']]);
});

test('the check cache folder is a slot of its own: no stacks shape finding, no environment, no tree finding', async (t) => {
  const { openHfs } = await import('../runtime/scripts/hfs/slots.mjs');
  const { stacksFindings } = await import('../runtime/scripts/hfs/rules/stacks.mjs');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-cache-slot-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const declaration = { hfs: 3, kind: 'app', project: 'cache-slot', sides: { be: { apps: [{ name: 'api', kind: 'api' }] }, fe: { apps: [{ name: 'web', kind: 'next' }] } } };
  fs.writeFileSync(path.join(root, 'hfs.json'), JSON.stringify(declaration));
  const opened = openHfs({ repoRoot: root });
  const cached = ['.starcistacks/cache/fingerprint.jsonl', '.starcistacks/cache/check/types/root.jsonl', '.starcistacks/cache/lint/be/modules/billing.jsonl', '.starcistacks/cache/test-coverage/be/src.jsonl'];
  for (const file of cached) assert.equal(opened.classifyPath(file).status, 'owned', `${file}`);
  assert.deepEqual(stacksFindings({ repoRoot: root, files: cached, resolver: opened }), []);
});
