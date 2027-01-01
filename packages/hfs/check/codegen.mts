// codegen.mts - the app's code generation that type programs read (contexts/work/lane.md, the `prepare` step). The convention is the one
// every app command already uses (`npm run codegen`, as the dev and build scripts and the CI build steps run it): a root `package.json` script named `codegen`. Its outputs are
// untracked (a gitignored `__generated__` folder), so a fresh tree has none and tsc would report every import of them. The `prepare` step runs it before any program is read (prepare.mts), on every
// run that reads one: nothing is kept of a generation.
import fs from 'node:fs';
import path from 'node:path';
import type { CommandRun } from './steps.mjs';

/** The failure code of a code generation that fails. */
export const TYPES_CODEGEN_FAILED = 'TYPES_CODEGEN_FAILED';

/** The root script `codegen` of the app, if it declares one. */
export function codegenScript(root: string): string | undefined {
  try {
    const scripts = (JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')) as { scripts?: Record<string, unknown> }).scripts;
    return typeof scripts?.['codegen'] === 'string' ? scripts['codegen'] : undefined;
  } catch {
    return undefined;
  }
}

export const inRepository = (folder: string): boolean => fs.existsSync(path.join(folder, '.git')) || (path.dirname(folder) !== folder && inRepository(path.dirname(folder)));

export interface CodegenResult {
  readonly state: 'none' | 'ran' | 'failed';
  /** The last lines the failed generation printed. */
  readonly message?: string;
}

const tailOf = (text: string): string => text.split('\n').map((line) => line.trim()).filter(Boolean).slice(-5).join(' | ').slice(0, 600);

/** Runs `npm run codegen` from the app root as a step of the check's plan. */
export async function runCodegen({ repoRoot, env, run }: { readonly repoRoot: string; readonly env: NodeJS.ProcessEnv; readonly run: CommandRun }): Promise<CodegenResult> {
  if (codegenScript(repoRoot) === undefined) return { state: 'none' };
  const result = await run({ kind: 'build', label: 'app check types codegen', cwd: repoRoot, argv: ['npm', 'run', 'codegen'], env });
  if (result.status !== 0 || result.error !== undefined) return { state: 'failed', message: `\`npm run codegen\` failed (exit ${String(result.status)}): ${result.error?.message ?? tailOf(`${result.stdout}\n${result.stderr}`)}` };
  return { state: 'ran' };
}
