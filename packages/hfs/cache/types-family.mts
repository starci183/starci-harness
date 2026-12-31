// types-family.mts - the `types` step of `app check` (contexts/work/lane.md): every program of the app through the native compiler (TypeScript 7), each in a child of its
// own (types-worker.mts), all asked for at once; the CLI's pool decides how many run together. Every run judges every program and keeps nothing.
// The app installs the native compiler beside TypeScript 5.9 as `@typescript/native` (an alias of `typescript`): ESLint's parser, hfs and Jest read code through 5.9.
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { allChildren, completedNode, runHeavyNode, type HeavyNodeRun } from '../runtime/scripts/api/node/run-node.mjs';
import { sortFindings } from './jsonl.mjs';
import type { CheckSession, FamilyReport, Finding } from './types.mjs';
import type { ProgramVerdict } from './types-worker.mjs';

/** One workspace program: `tsc -p <tsconfig> --noEmit`. Paths are app-relative posix. */
export interface TypesProgram {
  /** Unique in the app (`be`, `fe/apps/web`). */
  readonly name: string;
  /** The tsconfig the program is built from. */
  readonly tsconfig: string;
}

/** Judges one program; it throws when the compiler gave no verdict. */
export type ProgramRun = (program: TypesProgram) => Promise<ProgramVerdict>;

export interface TypesFamilyResult {
  readonly ran: readonly string[];
  readonly findings: readonly Finding[];
  readonly report: FamilyReport;
}

/** The native compiler of an app, by the name it is installed under. */
export const NATIVE_TYPESCRIPT = '@typescript/native';

const WORKER = fileURLToPath(new URL('./types-worker.mjs', import.meta.url));

/** The module of the app's native compiler that takes requests, resolved from the app root. */
export function nativeCompiler(appRoot: string): string {
  try {
    return createRequire(path.join(appRoot, 'package.json')).resolve(`${NATIVE_TYPESCRIPT}/sync`);
  } catch (cause) {
    throw new Error(`${NATIVE_TYPESCRIPT} is not installed: declare it in the devDependencies of the app root at its pin (npm:typescript@<version>) and run npm install`, { cause });
  }
}

/** What the child printed, or undefined when it is no verdict. */
function verdictOf(stdout: string): ProgramVerdict | undefined {
  try {
    const verdict = JSON.parse(stdout) as ProgramVerdict;
    return Number.isInteger(verdict.files) && Array.isArray(verdict.findings) ? verdict : undefined;
  } catch { return undefined; }
}

/** The programs of the app at `appRoot` in children of the CLI's pool. `compiler` is the module they load; the app's own by default. */
export function createProgramRun({ appRoot, execute, compiler }: { appRoot: string; execute?: HeavyNodeRun | undefined; compiler?: string | undefined }): ProgramRun {
  return async (program) => {
    const label = `app check types ${program.name}`;
    const result = completedNode(await runHeavyNode(execute, {
      kind: 'tsc', cacheMode: 'no-cache', label, args: [WORKER, compiler ?? nativeCompiler(appRoot), program.tsconfig],
      cwd: appRoot, workloadDir: path.resolve(appRoot, path.posix.dirname(program.tsconfig)), maxBuffer: 256 * 1024 * 1024,
    }), label);
    const verdict = result.status === 0 ? verdictOf(result.stdout) : undefined;
    if (verdict === undefined) throw new Error(`TypeScript gave no verdict for ${program.tsconfig} (exit ${String(result.status)}): ${result.stderr.trim().split('\n').slice(-3).join(' | ')}`);
    return verdict;
  };
}

/** What the programs found, sorted; two programs may read one file and say the same of it. */
export function distinctFindings(verdicts: readonly ProgramVerdict[]): Finding[] {
  const found = new Map(verdicts.flatMap((verdict) => verdict.findings).map((finding) => [JSON.stringify([finding.path, finding.line, finding.column, finding.rule, finding.message]), finding]));
  return sortFindings([...found.values()]);
}

/** Judges every program but the `blocked` ones, which read what could not be generated or built. */
export async function runTypesFamily({ session, programs, blocked, run }: { readonly session: CheckSession; readonly programs: readonly TypesProgram[]; readonly blocked: ReadonlySet<string>; readonly run: ProgramRun }): Promise<TypesFamilyResult> {
  const judged = programs.filter((program) => !blocked.has(program.name));
  const progress = session.progress.step('types', 'tsc', judged.length);
  let ended = 0;
  try {
    const verdicts = await allChildren(judged.map((program) => async () => {
      const verdict = await run(program);
      ended += 1;
      progress.tick(ended, 0, ended);
      return verdict;
    }));
    const findings = distinctFindings(verdicts);
    const report: FamilyReport = { family: 'types', mode: 'full', reason: 'every program, every run', checked: judged.length, reused: 0, newFindings: findings.length, knownFindings: 0, fixedFindings: 0 };
    session.report(report);
    return { ran: judged.map((program) => program.name), findings, report };
  } finally {
    progress.end();
  }
}
