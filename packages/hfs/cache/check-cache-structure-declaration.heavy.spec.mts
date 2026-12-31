// Only the parsed slot declaration ignores JSON spacing. Raw file rules and compiler reads still see the bytes.
import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createFakeSession } from './fake-session.mjs';
import { withRecording } from './recorded-reads.mjs';
import { declarationHash } from './structure-memo.mjs';
import { hashText } from './hash.mjs';
import { createDiskSession } from './session.mjs';
import { silentProgress } from './progress.mjs';
import { analyseStructure, judgeStructure } from './hfs-family.mjs';
import { judgeStructureApart } from './structure-judge.mjs';
import { bundledPresets } from '../managed/index.mjs';
import { appRepo, FILES, PORTABLE, changed, write } from '../test/helpers/check-cache-structure-support.mjs';
import { analysisNodeParallel, runPassParallel } from '../test/helpers/structure-rest-node.mjs';

test('spacing in the root declaration keeps both machine runs and the rule keys except its own file', async (t) => {
  const root = appRepo(t, { ...FILES, 'package.json': '{"scripts":{"show":"cat .demo/inputs"}}' });
  await runPassParallel(root, { realMachine: true });
  const cold = await runPassParallel(root, { realMachine: true });
  const original = FILES['hfs.json']!;
  write(root, 'hfs.json', ' ' + JSON.stringify(JSON.parse(original), null, 2) + '\n');
  const next = await runPassParallel(root, { realMachine: true });
  assert.deepEqual(next.pass.result.findings, cold.pass.result.findings);
  assert.deepEqual(changed(cold.hfs, next.hfs).filter((key) => !key.endsWith(' hfs')), ['hfs.json file-rules']);
  assert.equal(next.pass.report?.checked, 1);
  const plaintext = (pass: typeof next): boolean => pass.pass.result.findings.some((f) => f.code === 'HFS_SCRIPT_PLAINTEXT_LOAD' && f.path === 'package.json');
  assert.ok(plaintext(next));
  write(root, 'hfs.json', original.replace('"demo"', '"other"'));
  const moved = await runPassParallel(root, { realMachine: true });
  assert.equal(plaintext(moved), false);
  for (const name of ['be machine', 'fe machine', '. rule:scriptHygieneFindings']) assert.ok(changed(next.hfs, moved.hfs).includes(name), name);
});

test('a declaration edit while judging cannot publish a record for the old snapshot', async (t) => {
  const root = appRepo(t);
  const result = await runPassParallel(root, { during: () => write(root, 'hfs.json', ' ' + FILES['hfs.json']!) });
  assert.equal(result.hfs.length, 0);
});

test('only lossless JSON spacing can share the slot key', (t) => {
  const root = appRepo(t);
  const key = (text: string): string => {
    write(root, 'hfs.json', text);
    return declarationHash(root, hashText(text));
  };
  const original = '{"project":"a b","sides":{"be":{}}}';
  assert.equal(key(' \t' + original + '\n'), key(original));
  assert.notEqual(key(original), key(original.replace('a b', 'ab')));
  for (const text of ['{"bad":}', '{"a":1,"a":2}', '{"b":{"a":1,"\\u0061":2}}', '[1,2]', '{"a":1e400}', original + '\0']) {
    assert.equal(key(text), hashText(text));
    assert.notEqual(key(text), key(' ' + text));
  }
  assert.equal(declarationHash(root, hashText(original)), hashText(original), 'a different file on disk cannot supply the projection');
});

test('a second reader of hfs.json still records its bytes beside the slot reader', async (t) => {
  const slots = new URL('../runtime/scripts/hfs/slots.mjs', import.meta.url).href;
  const files = { ...FILES, 'both.mjs': 'import {readRepoDeclaration,loadSlotManifest} from ' + JSON.stringify(slots) + ';\nimport fs from "node:fs"; readRepoDeclaration(loadSlotManifest(),process.cwd());fs.readFileSync("hfs.json");\n' };
  const root = appRepo(t, files);
  const session = createFakeSession({ root, files });
  await withRecording(async (recording) => {
    const child = spawnSync(process.execPath, ['both.mjs'], { cwd: root, env: recording.env(process.env, path.join(root, 'both.mjs')), encoding: 'utf8' });
    assert.equal(child.status, 0, child.stderr);
    const reads = recording.reads(session, { slotDeclaration: true });
    assert.ok('marks' in reads && reads.marks.includes('file\thfs.json'), JSON.stringify(reads));
  });
});

test('the slot declaration on disk cannot publish under an absent index hash', async (t) => {
  const root = appRepo(t);
  const tracked = Object.keys(FILES).filter((file) => file !== 'hfs.json');
  const result = await runPassParallel(root, { tracked });
  assert.equal(result.hfs.length, 0);
});

test('a warm declaration must still match the snapshot before analysis, before judgment and after the child', async (t) => {
  const files = { ...FILES, 'package.json': '{}' };
  const root = appRepo(t, files);
  const tracked = Object.keys(files).sort();
  await runPassParallel(root, { realMachine: true, tracked });
  await runPassParallel(root, { realMachine: true, tracked });
  const edit = (): void => write(root, 'hfs.json', FILES['hfs.json']!.replace('"demo"', '"other"'));
  const open = () => createDiskSession({ root, tracked, env: {}, progress: silentProgress, journalRoot: false, fingerprint: PORTABLE });
  const session = open();
  const input = { repoRoot: root, tracked, hfs: true, secrets: true, presets: bundledPresets(), execute: analysisNodeParallel(), harness: { version: '0.0.0' } };
  const analyses = await analyseStructure(session, input);
  assert.deepEqual(analyses.answers.entries.map(([name]) => name), []);
  edit();
  await t.test('before lookup', async () => assert.rejects(analyseStructure(session, input), /hfs\.json changed/u));
  await t.test('no worker answer between halves', async () => assert.rejects(judgeStructure(session, input, analyses), /hfs\.json changed/u));
  write(root, 'hfs.json', FILES['hfs.json']!);
  await t.test('parent rejects a stale replacement', async () => {
    const replaced: string[] = [];
    const parent = { ...open(), replace: (folder: string) => void replaced.push(folder) };
    const fresh = await analyseStructure(parent, input);
    await assert.rejects(judgeStructureApart(parent, { ...input, execute: async (request) => {
      const result = await input.execute(request);
      assert.equal(result.status, 0);
      edit();
      return result;
    } }, fresh), /hfs\.json changed/u);
    assert.deepEqual(replaced, []);
  });
});
