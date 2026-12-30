// proves: BE_JOB_SHAPE
// The molds are judged inside the machine, so its record must move with everything they read. Every step compares the diff run with a `--fresh` one of the same tree.
import test from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { archFixture, writeFiles, type FileMap } from '../test/helpers/hfs-arch-fixture.mjs';
import { analysisNode, PORTABLE, structurePass } from '../test/helpers/check-cache-structure-support.mjs';
import { silentProgress } from './progress.mjs';
import { createDiskSession } from './session.mjs';
import { trackedFiles } from '../runtime/scripts/hfs/check.mjs';
import { bundledPresets } from '../managed/index.mjs';

const BASE = 'src/modules/platform/jobs/index.ts';
const processor = (job: string, base: boolean): string => (base
  ? `import { FencedProcessor } from '../../../../../modules/platform/jobs'\nexport class ${job}Processor extends FencedProcessor { async process(): Promise<void> {} }\n`
  : `export class ${job}Processor { async process(): Promise<void> {} }\n`);
const queue = (job: string): string => `src/features/jobs/${job}/transport/queue/${job}.processor.ts`;
const PLAIN = 'src/modules/domain/books/books.service.ts';
const FILES: FileMap = {
  [BASE]: 'export abstract class FencedProcessor { abstract process(): Promise<void> }\n',
  [queue('mail')]: processor('Mail', true),
  [queue('send')]: processor('Send', false),
  // imports A, and no mold asks types of it
  '../fe/tsconfig.json': JSON.stringify({ compilerOptions: { strict: true }, include: ['src/**/*.ts'] }),
  '../fe/src/page.ts': 'export const page = 1;\n',
  [PLAIN]: "import type { FencedProcessor } from '../../platform/jobs'\nexport class Books { run(of: FencedProcessor): void { void of } }\n",
};

function app(t: TestContext): { side: string; root: string } {
  const side = archFixture(t, { files: FILES, declaration: { patterns: ['fenced-job', 'queue'] } });
  const root = path.dirname(side);
  const compiler = createRequire(import.meta.url).resolve('typescript');
  const declared = JSON.parse(fs.readFileSync(path.join(root, 'hfs.json'), 'utf8')) as { sides: { fe: object } };
  writeFiles(root, {
    'hfs.json': JSON.stringify({ ...declared, sides: { ...declared.sides, fe: { ...declared.sides.fe, grammar: 'core' } } }),
    '.gitignore': 'node_modules\n',
    'node_modules/typescript/package.json': JSON.stringify({ name: 'typescript', version: '5.9.3', main: 'index.js' }),
    'node_modules/typescript/index.js': `module.exports = require(${JSON.stringify(compiler)});\n`,
  });
  execFileSync('git', ['add', '-A'], { cwd: root });
  return { side, root };
}

/** `children`: the back-end children that build a program, by step: none when the record of the machine stands. */
interface Run { findings: string[]; children: string[] }

/** One structure pass with the real machine; `fresh` recomputes the family. */
async function pass(root: string, options: { fresh?: boolean; unstaged?: boolean } = {}): Promise<Run> {
  if (options.unstaged !== true) execFileSync('git', ['add', '-A'], { cwd: root });
  const tracked = trackedFiles(root);
  // a fresh run answers from nothing, so it works on a copy and leaves the records of the diff runs alone
  const at = options.fresh ? fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-molds-fresh-')) : root;
  if (options.fresh) fs.cpSync(root, at, { recursive: true });
  try {
    const session = createDiskSession({ root: at, tracked, env: {}, progress: silentProgress, journalRoot: false, fingerprint: PORTABLE, ...(options.fresh ? { full: new Set(['hfs' as const]) } : {}) });
    const children: string[] = [], child = analysisNode();
    const execute: typeof child = async (request) => { const found = /^app check hfs (machine) be$/u.exec(request.label); if (found?.[1] !== undefined) children.push(found[1]); return child(request); };
    const result = await structurePass(session, { repoRoot: at, tracked, hfs: true, secrets: false, presets: bundledPresets(), execute, harness: { version: '0.0.0' } });
    assert.deepEqual(session.flush().warnings, []);
    const findings = result.result.findings.filter((finding) => finding.code.startsWith('BE_') || finding.code.startsWith('ARCH_'))
      .map((finding) => `${finding.code} ${String(finding.path)}:${String(finding.line)} ${String(finding.message)}`).sort();
    return { findings, children };
  } finally { if (options.fresh) fs.rmSync(at, { recursive: true, force: true }); }
}

/** A diff run that reports what a fresh run of the same tree reports. */
async function same(root: string, options: Parameters<typeof pass>[1] = {}): Promise<Run> {
  const diff = await pass(root, options);
  const fresh = await pass(root, { ...options, fresh: true });
  assert.deepEqual(diff.findings, fresh.findings, 'the diff run reports what --fresh reports');
  return diff;
}

const faulty = (run: Run, file: string): boolean => run.findings.some((finding) => finding.startsWith(`BE_JOB_SHAPE be/${file}:`));

test('a file git does not track yet is judged, and the machine is due again when it changes', async (t) => {
  const { side, root } = app(t);
  await same(root);

  writeFiles(side, { [queue('push')]: processor('Push', false) });
  const added = await same(root, { unstaged: true });
  assert.deepEqual(added.children, ['machine']);
  assert.ok(faulty(added, queue('push')));
  const still = await same(root, { unstaged: true });
  assert.deepEqual(still.children, [], 'nothing changed');
  assert.ok(faulty(still, queue('push')), 'its fault stands');

  writeFiles(side, { [queue('push')]: processor('Push', true) });
  const mended = await same(root, { unstaged: true });
  assert.deepEqual(mended.children, ['machine']);
  assert.ok(!faulty(mended, queue('push')));
});

test('generated code git ignores is part of what the machine rests on', async (t) => {
  const { side, root } = app(t);
  const generated = 'src/modules/platform/jobs/__generated__/base.ts';
  writeFiles(root, { '.gitignore': 'node_modules\n__generated__\n' });
  writeFiles(side, { [BASE]: "export { FencedProcessor } from './__generated__/base'\n", [generated]: String(FILES[BASE]) });
  const cold = await same(root);
  assert.ok(!faulty(cold, queue('mail')));

  writeFiles(side, { [generated]: 'export abstract class Other {}\n' });
  const moved = await same(root);
  assert.deepEqual(moved.children, ['machine']);
  assert.ok(faulty(moved, queue('mail')));
});

test('a declaration of an installed @starci package is part of what the machine rests on', async (t) => {
  const { root } = app(t);
  const at = 'node_modules/@starci/ours';
  writeFiles(root, { [`${at}/package.json`]: JSON.stringify({ name: '@starci/ours', version: '1.0.0', types: 'index.d.ts' }), [`${at}/index.d.ts`]: 'export declare const ours: number;\n' });
  writeFiles(root, { 'package-lock.json': JSON.stringify({ lockfileVersion: 3, packages: { '': {}, [at]: { version: '1.0.0' } } }) });
  writeFiles(path.join(root, 'be'), { [PLAIN]: "import { ours } from '@starci/ours'\nexport class Books { run(): unknown { return ours } }\n" });
  await same(root);
  assert.deepEqual((await same(root)).children, [], 'nothing changed');

  // the same version with other declarations: nothing but the file says it
  writeFiles(root, { [`${at}/index.d.ts`]: 'export declare const ours: string;\n' });
  assert.deepEqual((await same(root)).children, ['machine']);
});
