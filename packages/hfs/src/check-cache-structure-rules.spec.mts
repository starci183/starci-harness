// The per-file rules of the structure pass (`perFileRules` of check.mts), proved the way the lint cache proves its crossFileInputs: by running them under a file-system recorder.
// A per-file rule judges a file from that file's bytes and its declared `deps` alone: its findings over many files are the findings over each file on its own, every finding carries
// the path of the file it judges, and running it on one file reads that file and its deps under the app root and nothing else.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createFakeSession } from '../cache/fake-session.mjs';
import { RecordSet } from '../cache/records.mjs';
import { createStructureMemo } from '../cache/structure-memo.mjs';
import { perFileRules, trackedFiles } from '../runtime/scripts/hfs/check.mjs';
import { createSlotResolver, loadSlotManifest, readRepoDeclaration } from '../runtime/scripts/hfs/slots.mjs';
import { RULE_FILES, appRepo, filesOf, recordFs, write } from './check-cache-structure-support.mjs';

for (const scope of ['', 'be', 'fe'] as const) {
  test(`per-file rules ${scope === '' ? 'of the app root' : `of the ${scope} side`} judge a file from that file and its declared deps alone`, (t) => {
    const root = appRepo(t, RULE_FILES);
    const declaration = readRepoDeclaration(loadSlotManifest(), root);
    const resolver = createSlotResolver(loadSlotManifest(), declaration);
    const repo = scope === '' ? declaration : declaration.sides![scope]!;
    const scoped = scope === '' ? resolver : resolver.sides![scope]!;
    const scopeRoot = scope === '' ? root : path.join(root, scope);
    const prefix = scope === '' ? '' : `${scope}/`;
    const tracked = trackedFiles(root).filter((file) => (scope === '' ? !file.startsWith('be/') && !file.startsWith('fe/') : file.startsWith(prefix))).map((file) => file.slice(prefix.length));
    const rules = perFileRules({ repoRoot: scopeRoot, repo, resolver: scoped, inScope: () => true });
    const render = (findings: readonly object[]): string[] => findings.map((finding) => JSON.stringify(finding, Object.keys(finding).sort())).sort();
    let judged = 0;
    for (const rule of rules) {
      const together = rule.run([...tracked]);
      const apart: unknown[] = [];
      for (const file of tracked) {
        const deps = rule.deps?.(file) ?? [];
        const { value, accessed } = recordFs(scopeRoot, () => rule.run([file]));
        const allowed = new Set([file, ...deps].map((each) => each));
        const stray = [...filesOf(accessed)].filter((each) => !allowed.has(each) && each !== '.');
        assert.deepEqual(stray, [], `${rule.id} on ${file} read files it did not declare`);
        for (const finding of value) assert.equal(finding.path, file, `${rule.id}: a finding of ${file} names another path`);
        apart.push(...value);
      }
      judged += together.length;
      assert.deepEqual(render(together), render(apart as object[]), `${rule.id}: the findings over all files are the findings over each file alone`);
    }
    assert.ok(judged > 0, 'the fixture makes the rules find something in this scope');
  });
}

test('the README\'s secret findings do read the manifest beside it, and the rule declares it', (t) => {
  const root = appRepo(t, RULE_FILES);
  const declaration = readRepoDeclaration(loadSlotManifest(), root);
  const rule = perFileRules({ repoRoot: root, repo: declaration, resolver: createSlotResolver(loadSlotManifest(), declaration), inScope: () => true }).find((each) => each.id === 'secret')!;
  const { accessed } = recordFs(root, () => rule.run(['docs/README.md']));
  assert.ok(filesOf(accessed).has('docs/.starcistacks/application-stacks.yaml'));
  assert.deepEqual(rule.deps?.('docs/README.md'), ['docs/.starcistacks/application-stacks.yaml']);
  assert.deepEqual(rule.deps?.('be/src/clean.ts') ?? [], []);
});

test('a version move in a lockfile reuses its path verdict only when no rule reads its content', (t) => {
  const lock = 'package-lock.json', custody = '.secrets/package-lock.json', hook = '.husky/package-lock.json';
  const initial = JSON.stringify({ packages: { 'node_modules/demo': { version: '1.0.0' } } });
  const root = appRepo(t, { ...RULE_FILES, [lock]: initial, [custody]: initial, [hook]: 'echo ok\n' });
  const manifest = loadSlotManifest(), repo = readRepoDeclaration(manifest, root);
  const rules = perFileRules({ repoRoot: root, repo, resolver: createSlotResolver(manifest, repo), inScope: () => true });
  const records = new RecordSet();
  const pass = (file: string, text: string, reuse: boolean, consumers = rules) => {
    write(root, file, text);
    const session = createFakeSession({ root, files: { [file]: text } });
    const { memo, counts } = createStructureMemo({ session, records, reuse, root, tracked: [file], judge: 'same' });
    const { value, accessed } = recordFs(root, () => memo.files(root, [file], consumers));
    return { value, files: filesOf(accessed), counts };
  };
  const first = pass(lock, initial, false);
  const raised = initial.replace('1.0.0', '1.0.1');
  const next = pass(lock, raised, true);
  assert.equal(next.counts.filesChecked, 0, 'no rule judges the lock contents');
  assert.equal(next.counts.filesReused, 1, 'the path verdict was reused');
  assert.deepEqual(next.value, first.value);
  assert.deepEqual(next.value, pass(lock, raised, false).value);
  assert.equal(next.files.has(lock), false);
  assert.equal(records.toArray().length, 1);
  const refused = pass(custody, raised, true);
  assert.ok(refused.value.some((item) => item.path === custody && (item.code === 'HFS_SECRET_CUSTODY' || item.code === 'HFS_PLAINTEXT_SECRET')));
  assert.deepEqual(refused.value, pass(custody, initial, false).value);
  assert.equal(pass(hook, 'echo ok\n', false).counts.filesChecked, 1);
  const changed = pass(hook, ['echo ok', '||', 'true\n'].join(' '), true);
  assert.equal(changed.counts.filesChecked, 1);
  assert.ok(changed.value.some((item) => item.path === hook && item.code === 'HFS_BYPASS_MARKER'));
  const extra = [...rules, { id: 'new-reader', run: () => [] }];
  assert.equal(pass(lock, initial, false, extra).counts.filesChecked, 1);
  assert.equal(pass(lock, raised, true, extra).counts.filesChecked, 1);
  assert.equal(pass(lock, raised, true, extra).counts.filesReused, 1);
});

test('the memo still rejects records when a dependency or the file changes during the check', () => {
  const file = 'package-lock.json', dep = 'manifest.json';
  const session = createFakeSession({ files: { [file]: 'old', [dep]: 'base' } });
  const records = new RecordSet();
  const { memo, counts } = createStructureMemo({ session, records, reuse: true, root: session.root, tracked: [file, dep], judge: 'same' });
  const reader = { id: 'manifest-reader', readsContent: () => false, deps: () => [dep], run: () => { session.setFile(dep, 'changed'); return []; } };
  memo.files(session.root, [file], [reader]);
  assert.equal(counts.filesChecked, 1);
  assert.equal(records.toArray().length, 0, 'dependency moved during the check');
  memo.files(session.root, [file], [{ id: 'content-reader', run: () => { session.setFile(file, 'changed'); return []; } }]);
  assert.equal(counts.filesChecked, 2);
  assert.equal(records.toArray().length, 0, 'file moved during the check');
});
