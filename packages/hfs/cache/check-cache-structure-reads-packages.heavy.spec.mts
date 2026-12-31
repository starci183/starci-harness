// The installed @starci packages and the generated code.
// contexts/work/lane.md: a whole-program part of the structure step (cache/hfs-family.mts) is judged again when something its run read changed, and only then. The
// children run for real over a small app; the fingerprint stands still, so what is judged again is the key's doing alone.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { git } from './git.mjs';
import type { HeavyNodeRun } from '../runtime/scripts/api/node/run-node.mjs';
import { appRepo, write } from '../test/helpers/check-cache-structure-support.mjs';
import { ALL, APP, app, parallelNode, runPass as pass, started } from '../test/helpers/check-cache-structure-reads-support.mjs';

test('a doc comment in the declarations of a @starci package repeats nothing, a type in them or a file they lead to does', async (t) => {
  const root = appRepo(t, { ...APP, 'be/src/uses.ts': "import { ours } from '@starci/ours';\nexport const uses: number = ours;\n" });
  const at = 'node_modules/@starci/ours';
  write(root, `${at}/package.json`, JSON.stringify({ name: '@starci/ours', version: '1.0.0', types: 'index.d.ts' }));
  write(root, `${at}/index.d.ts`, 'export declare const ours: number;\n');
  write(root, `${at}/more.d.ts`, 'declare const more: number;\n');
  assert.deepEqual(await started(root), ALL);
  write(root, `${at}/index.d.ts`, '/** What it is for. */\nexport declare const ours: number;\n');
  assert.deepEqual(await started(root), [], 'no rule of the machine reads a comment of a package');
  write(root, `${at}/index.d.ts`, 'export declare const ours: 3;\n');
  assert.deepEqual(await started(root), ['machine be']);
  write(root, `${at}/index.d.ts`, '/// <reference path="./more.d.ts" />\nexport declare const ours: 3;\n');
  assert.deepEqual(await started(root), ['machine be'], 'a comment that names a file is no note');
});

test('the wide key of a run nobody followed holds what installed @starci packages declare and what was generated', async (t) => {
  const root = app(t);
  const at = 'node_modules/@starci/ours';
  write(root, `${at}/package.json`, JSON.stringify({ name: '@starci/ours', version: '1.0.0', types: 'index.d.ts' }));
  write(root, `${at}/index.d.ts`, 'export declare const ours: number;\n');
  const locked = JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8')) as { packages: Record<string, unknown> };
  write(root, 'package-lock.json', JSON.stringify({ ...locked, packages: { ...locked.packages, [at]: { version: '1.0.0' } } }));
  const ignored = path.join(root, '.gitignore');
  write(root, '.gitignore', `${fs.existsSync(ignored) ? fs.readFileSync(ignored, 'utf8') : ''}\n__generated__\n`);
  const generated = 'packages/made/__generated__/schema.ts';
  write(root, generated, 'export type Made = number;\n');

  const child = parallelNode();
  const due = async (): Promise<boolean> => {
    git(root, ['add', '-A']);
    let ran = false;
    const lost: HeavyNodeRun = async (request) => { const machine = request.label.endsWith('machine be'); ran ||= machine; return child(machine ? { ...request, env: { ...request.env, NODE_OPTIONS: '' } } : request); };
    await pass(root, { execute: lost, realMachine: true });
    return ran;
  };
  assert.equal(await due(), true);
  assert.equal(await due(), false, 'nothing changed');
  write(root, `${at}/index.d.ts`, 'export declare const ours: string;\n');
  assert.equal(await due(), true, 'a type a @starci package declares');
  assert.equal(await due(), false);
  write(root, generated, 'export type Made = string;\n');
  assert.equal(await due(), true, 'generated code');
});
