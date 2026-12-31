// A manifest that goes while a worker reads it: neither the run of the worker nor its previous answer is kept.
// contexts/work/lane.md: a whole-program part of the structure step (cache/hfs-family.mts) is judged again when something its run read changed, and only then. The
// children run for real over a small app; the fingerprint stands still, so what is judged again is the key's doing alone.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { git } from './git.mjs';
import { runNode, type HeavyNodeRun } from '../runtime/scripts/api/node/run-node.mjs';
import { analysisNode, appRepo, write } from '../test/helpers/check-cache-structure-support.mjs';
import { APP, emitted, runPass as pass } from '../test/helpers/check-cache-structure-reads-support.mjs';

test('a manifest lost after a worker read it leaves no broad record for the worker or its previous answer', async (t) => {
  const root = appRepo(t, { ...APP, 'be/apps/api/src/app.module.ts': 'export class AppModule {}\n' });
  const at = 'node_modules/@starci/kit/package.json';
  const helper = new URL('../runtime/scripts/lib/unpinned-manifest.mjs', import.meta.url);
  const script = `import fs from 'node:fs'; fs.watchFile('x', { persistent: false }, () => {}); import { unpinnedManifest } from ${JSON.stringify(helper.href)}; unpinnedManifest(${JSON.stringify(path.join(root, at))});`;
  const selected = (records: Awaited<ReturnType<typeof pass>>['hfs']): string[] => records
    .filter(({ step, path: side }) => side === 'be' && ['contract-emit', 'machine', 'unused-symbol'].includes(step)).map(({ step }) => step).sort();
  const all = ['contract-emit', 'machine', 'unused-symbol'];
  assert.deepEqual(selected((await pass(root, { realMachine: true })).hfs), all);
  write(root, 'be/src/uses.ts', 'export const uses = 2;\n');
  git(root, ['add', '-A']);
  const child = analysisNode();
  const execute: HeavyNodeRun = async (request) => {
    if (!request.label.startsWith('app emit ') && !request.label.endsWith(' be')) return child(request);
    write(root, at, '{}');
    const ran = runNode([`--import=data:text/javascript,${encodeURIComponent(script)}`, ...request.args], { cwd: request.cwd, env: request.env ?? {} });
    fs.unlinkSync(path.join(root, at));
    return { status: ran.status, signal: ran.signal, stdout: ran.stdout, stderr: ran.stderr, error: ran.error };
  };
  const lost = await pass(root, { execute, realMachine: true });
  assert.equal(lost.pass.unfollowed.filter(({ why }) => why.includes('changed during the run')).length, 3);
  assert.deepEqual(selected(lost.hfs), []);
  assert.deepEqual(await emitted(root), ['api schema-worker.mjs']);
  assert.deepEqual(await emitted(root), []);
});
