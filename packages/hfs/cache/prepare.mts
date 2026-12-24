// prepare.mts - what must stand on disk before a program of the app is read: its generated code (codegen.mts) and the workspace packages it resolves through a build output
// (built-packages.mts). Both write into the work tree, so they are one step of the check, before every step that reads those files (schedule.mts); each is skipped while its
// stamp holds. A failure is a finding of the `types` step, and the whole-program steps of the run then write no record.
import { buildPackages, builtPackagesOf, type BuiltPackage, type PackageBuildResult } from './built-packages.mjs';
import { runCodegen, type CodegenResult } from './codegen.mjs';
import { toolCacheDir } from './run-log.mjs';
import type { CommandRun } from './steps.mjs';
import type { CheckSession } from './types.mjs';

export interface Prepared {
  readonly generated: CodegenResult;
  readonly built: readonly BuiltPackage[];
  /** What the builds came to; undefined when none ran: the app has no such package, or its generation failed first. */
  readonly builds: PackageBuildResult | undefined;
}

/** Whether something the programs read could not be made. */
export const isUnbuilt = (prepared: Prepared | undefined): boolean => prepared !== undefined && (prepared.generated.state === 'failed' || (prepared.builds?.failed.length ?? 0) > 0);

/** Generates the app's code, then builds its built packages, dependencies first. */
export async function prepareInputs({ session, repoRoot, tracked, env, run }: { readonly session: CheckSession; readonly repoRoot: string; readonly tracked: readonly string[]; readonly env: NodeJS.ProcessEnv; readonly run: CommandRun }): Promise<Prepared> {
  const built = builtPackagesOf(repoRoot, tracked);
  const folder = toolCacheDir(repoRoot, env);
  const generated = await runCodegen({ session, repoRoot, toolCacheDir: folder, env, run });
  const builds = generated.state === 'failed' || built.length === 0 ? undefined : await buildPackages({ session, repoRoot, built, toolCacheDir: folder, env, run });
  return { generated, built, builds };
}
