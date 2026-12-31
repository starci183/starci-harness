// roots.mts - the one place that names a root of the runtime and says which tree wins when two hold the same record.
//
// A component that needs "which directory" asks here, so no component resolves it by itself (the wrong-tree reads it prevents:
// a brand record read from the product's main checkout, a capture tool looked up only in product dirs, generated files written
// through a home record, a Kernel start gated by another tree's build). The roots, each with its one resolver:
//   runtime tree       runtimeTree        the checkout this code runs from (derived from the module location, never from a record)
//   runtime state      runtimeState       <runtime tree>/.runtime, or STARCI_LOCAL_ROOT
//   temp root          tempRoot           STARCI_TEMP_ROOT, the owner config, else the OS directory
//   invocation dir     invocationDir      where the command was started; only ever a default for a flag the caller may override
//   work dir           workDirName        the name of the Work records directory inside a product tree
//   product trees      treesInOrder       the workflow tree first, then the product's main checkout
//   Work records       workRecordPath     the first tree that holds the record, else the main checkout's path
//   tool lookups       toolSearchDirs     the tree the work happens in first, the runtime's own install last
// The workflow tree itself, a job's placement and the Critic directory are registry facts: the worktree registry resolves
// them, and a caller hands the result in as `tree`.
// The `root-adhoc` self-check (scripts/checks/check-root-adhoc.mjs) refuses a new path built from the process working
// directory or from the Work directory name outside this module.
import path from 'node:path';

export { tempRoot } from '../../engine/temp-root.mjs';
export { starciLocalRoot, starciSourceRoot } from '../../engine/runtime-root.mjs';


/** The directory a command was started in: `io.cwd` when the caller injects one, else the process working directory. A default for flags only. */
export const invocationDir = (io: { cwd?: string } | undefined = undefined): string => path.resolve(io?.cwd ?? process.cwd());

/** The trees (workflow tree, main checkout) a product's records may live in. */
export interface TreeOptions { tree?: string | null; repo?: string | null }
