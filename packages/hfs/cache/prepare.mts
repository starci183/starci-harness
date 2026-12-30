// prepare.mts - what must stand on disk before a program of the app is read: its generated code (codegen.mts) and the workspace packages it resolves through a build output
// (built-packages.mts). Both write into the work tree, so they are one step of the check, before every step that reads those files (schedule.mts); each is skipped while its
// stamp holds. What it could not make is its own finding, and every part of the check that reads it is then named as not judged: what it found would only say that the files are missing.
import type { CheckFinding } from '../runtime/scripts/hfs/check.mjs';
import { buildPackages, builtPackagesOf, builtPackagesOfSide, TYPES_PACKAGE_BUILD_FAILED, type BuiltPackage, type PackageBuildResult } from './built-packages.mjs';
import { inCi } from './distribution-checks.mjs';
import { machineStore } from './machine-store.mjs';
import { runCodegen, TYPES_CODEGEN_FAILED, type CodegenResult } from './codegen.mjs';
import { toolCacheDir } from './run-log.mjs';
import type { CommandRun } from './steps.mjs';
import type { CheckSession } from './types.mjs';

export interface Prepared {
  readonly generated: CodegenResult;
  readonly built: readonly BuiltPackage[];
  /** What the builds came to; undefined when none ran: the app has no such package, or its generation failed first. */
  readonly builds: PackageBuildResult | undefined;
}

/** What the programs of the app read and this run could not make. */
export type Unmade = 'generated code' | 'built packages';

export const unmadeOf = (prepared: Prepared | undefined): Unmade | undefined =>
  prepared?.generated.state === 'failed' ? 'generated code' : (prepared?.builds?.failed.length ?? 0) > 0 ? 'built packages' : undefined;

/** The findings of the step: a failed generation, else each package whose build failed. */
export function prepareFindings({ generated, builds }: Prepared): CheckFinding[] {
  const finding = (code: string, path: string, message: string): CheckFinding => ({ code, level: 'error', engine: 'tsc', path, message });
  if (generated.state === 'failed') return [finding(TYPES_CODEGEN_FAILED, 'package.json', generated.message ?? 'npm run codegen failed')];
  return (builds?.failed ?? []).map(({ pkg, message }) => finding(TYPES_PACKAGE_BUILD_FAILED, `${pkg.dir}/package.json`, message));
}

/** Generates the app's code, then builds its built packages, dependencies first; with `side`, only those that side reads. */
export async function prepareInputs({ session, repoRoot, tracked, env, run, side }: { readonly session: CheckSession; readonly repoRoot: string; readonly tracked: readonly string[]; readonly env: NodeJS.ProcessEnv; readonly run: CommandRun; /** The one side a run that only lints was asked for. */ readonly side?: string | undefined }): Promise<Prepared> {
  const all = builtPackagesOf(repoRoot, tracked);
  const built = side === undefined ? all : builtPackagesOfSide(repoRoot, tracked, all, side);
  const folder = toolCacheDir(repoRoot, env);
  const generated = await runCodegen({ session, repoRoot, toolCacheDir: folder, env, run });
  const builds = generated.state === 'failed' || built.length === 0 ? undefined : await buildPackages({ session, repoRoot, built, toolCacheDir: folder, env, run, store: inCi(env) ? undefined : machineStore(repoRoot, env), fresh: session.decide('types').reason === '--fresh' });
  return { generated, built, builds };
}
