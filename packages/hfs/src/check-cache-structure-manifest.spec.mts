import test from 'node:test';
import assert from 'node:assert/strict';
import { createFakeSession } from '../cache/fake-session.mjs';
import { RecordSet } from '../cache/records.mjs';
import { createStructureMemo } from '../cache/structure-memo.mjs';
import { docFreshFindings } from '../runtime/scripts/hfs/rules/doc-fresh.mjs';
import { scriptHygieneFindings } from '../runtime/scripts/hfs/rules/script-hygiene.mjs';
import { readJson } from '../runtime/scripts/hfs/rules/read.mjs';
import { appRepo, write } from './check-cache-structure-support.mjs';

test('root package pins leave doc and script records intact while their observable inputs rejudge', (t) => {
  const manifest = 'package.json';
  const files = {
    [manifest]: '{}', 'README.md': 'npm run build\nnpm run ship --workspaces\n',
    'be/package.json': '{"scripts":{"ship":"ok"}}', 'hfs.json': '{"project":"demo"}',
  };
  const root = appRepo(t, files);
  const records = new RecordSet();
  const context = { repoRoot: root, files: Object.keys(files), repo: { kind: 'app', profile: 'app' }, isRoot: true };
  const check = (text: string, expected: string[]) => {
    write(root, manifest, text);
    const session = createFakeSession({ root, files: { ...files, [manifest]: text } });
    const { memo } = createStructureMemo({ session, root, tracked: context.files, records, reuse: true, judge: 'one' });
    const checked: string[] = [];
    for (const finder of [docFreshFindings, scriptHygieneFindings]) {
      const result = memo.keyed(root, finder.name, () => {
        checked.push(finder.name);
        return finder(context);
      });
      assert.deepEqual(result, finder(context));
    }
    assert.deepEqual(checked, expected);
  };
  const docs = docFreshFindings.name, scripts = scriptHygieneFindings.name;
  const base = { workspaces: { packages: ['be'] }, scripts: { build: 'ok', lint: 'set -x' } };
  check(JSON.stringify(base), [docs, scripts]);
  check(JSON.stringify({ ...base, devDependencies: { tool: '2.0.0' } }), []);
  check(JSON.stringify({ ...base, scripts: { lint: 'set -x', build: 'ok' } }), [scripts]);
  check(JSON.stringify({ ...base, scripts: { lint: 'set -x', make: 'ok' } }), [docs]);
  check(JSON.stringify({ ...base, scripts: { lint: 'ok', make: 'ok' } }), [scripts]);
  check(JSON.stringify({ workspaces: ['absent'], scripts: { lint: 'ok', make: 'ok' } }), [docs]);
  check('{', [docs, scripts]);
  check(JSON.stringify(base), [docs, scripts]);
  check(JSON.stringify(['ordered-scripts', ['ok', 'set -x']]), [docs, scripts]);
  check(JSON.stringify(base), [docs, scripts]);
  check(' '.repeat(1024 * 1024) + JSON.stringify(base), [docs, scripts]);
});

test('a pin edit during a keyed run cannot publish even a script-only result', (t) => {
  const file = 'package.json', original = '{"scripts":{"test":"ok"}}';
  const files = { [file]: original };
  const root = appRepo(t, files);
  const session = createFakeSession({ root, files });
  const records = new RecordSet();
  const { memo } = createStructureMemo({ session, root, tracked: [file], records, reuse: true, judge: 'one' });
  memo.keyed(root, scriptHygieneFindings.name, () => {
    readJson(root, file);
    const edited = '{"scripts":{"test":"ok"},"version":"1.1.0"}';
    write(root, file, edited);
    session.setFile(file, edited);
    return [];
  });
  assert.equal(records.get('.', 'rule:scriptHygieneFindings'), undefined);
});
