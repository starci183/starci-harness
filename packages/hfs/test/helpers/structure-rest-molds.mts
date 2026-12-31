// structure-rest-molds.mts - the app and the passes of the specs that judge the molds inside the machine (cache/check-cache-structure-molds*.heavy.spec.mts).
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { archFixture, writeFiles, type FileMap } from './hfs-arch-fixture.mjs';
import { PORTABLE, structurePass } from './check-cache-structure-support.mjs';
import { analysisNodeParallel } from './structure-rest-node.mjs';
import { silentProgress } from '../../cache/progress.mjs';
import { createDiskSession } from '../../cache/session.mjs';
import { trackedFiles } from '../../runtime/scripts/hfs/check.mjs';
import { bundledPresets } from '../../managed/index.mjs';

export const BASE = 'src/modules/platform/jobs/index.ts';
export const processor = (job: string, base: boolean): string => (base
  ? `import { FencedProcessor } from '../../../../../modules/platform/jobs'\nexport class ${job}Processor extends FencedProcessor { async process(): Promise<void> {} }\n`
  : `export class ${job}Processor { async process(): Promise<void> {} }\n`);
export const queue = (job: string): string => `src/features/jobs/${job}/transport/queue/${job}.processor.ts`;
export const PLAIN = 'src/modules/domain/books/books.service.ts';
export const FILES: FileMap = {
  [BASE]: 'export abstract class FencedProcessor { abstract process(): Promise<void> }\n',
  [queue('mail')]: processor('Mail', true),
  [queue('send')]: processor('Send', false),
  // imports A, and no mold asks types of it
  '../fe/tsconfig.json': JSON.stringify({ compilerOptions: { strict: true }, include: ['src/**/*.ts'] }),
  '../fe/src/page.ts': 'export const page = 1;\n',
  [PLAIN]: "import type { FencedProcessor } from '../../platform/jobs'\nexport class Books { run(of: FencedProcessor): void { void of } }\n",
};

export function app(t: TestContext): { side: string; root: string } {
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
export interface Run { findings: string[]; children: string[] }

/** One structure pass with the real machine; `fresh` recomputes the family. */
async function pass(root: string, options: { fresh?: boolean; unstaged?: boolean } = {}): Promise<Run> {
  if (options.unstaged !== true) execFileSync('git', ['add', '-A'], { cwd: root });
  const tracked = trackedFiles(root);
  // a fresh run answers from nothing, so it works on a copy and leaves the records of the diff runs alone
  const at = options.fresh ? fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-molds-fresh-')) : root;
  if (options.fresh) fs.cpSync(root, at, { recursive: true });
  try {
    const session = createDiskSession({ root: at, tracked, env: {}, progress: silentProgress, journalRoot: false, fingerprint: PORTABLE, ...(options.fresh ? { full: new Set(['hfs' as const]) } : {}) });
    const children: string[] = [], child = analysisNodeParallel();
    const execute: typeof child = async (request) => { const found = /^app check hfs (machine) be$/u.exec(request.label); if (found?.[1] !== undefined) children.push(found[1]); return child(request); };
    const result = await structurePass(session, { repoRoot: at, tracked, hfs: true, secrets: false, presets: bundledPresets(), execute, harness: { version: '0.0.0' } });
    assert.deepEqual(session.flush().warnings, []);
    const findings = result.result.findings.filter((finding) => finding.code.startsWith('BE_') || finding.code.startsWith('ARCH_'))
      .map((finding) => `${finding.code} ${String(finding.path)}:${String(finding.line)} ${String(finding.message)}`).sort();
    return { findings, children };
  } finally { if (options.fresh) fs.rmSync(at, { recursive: true, force: true }); }
}

/** A diff run that reports what a fresh run of the same tree reports. */
export async function same(root: string, options: Parameters<typeof pass>[1] = {}): Promise<Run> {
  // side by side: the fresh run has taken its copy before it first waits, so the diff run starts from the records it would have
  const [fresh, diff] = await Promise.all([pass(root, { ...options, fresh: true }), pass(root, options)]);
  assert.deepEqual(diff.findings, fresh.findings, 'the diff run reports what --fresh reports');
  return diff;
}

export const faulty = (run: Run, file: string): boolean => run.findings.some((finding) => finding.startsWith(`BE_JOB_SHAPE be/${file}:`));
