// migrate-git.mts - what the two halves of `starci app stacks migrate` share: the refusal and the git runner.
import { spawnSync } from 'node:child_process';

/** The refusal of a migration that cannot be planned. */
export class MigrateRefusal extends Error {
  readonly code: string;
  constructor(code: string, message: string) { super(message); this.code = code; }
}

/** Runs git in the app root; throws STACKS_MIGRATE_GIT naming the command when it fails. */
export type GitRun = (args: string[]) => void;
/** The git runner of an app root. */
export const gitIn = (root: string): GitRun => (args) => {
  const run = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  if (run.status !== 0) throw new MigrateRefusal('STACKS_MIGRATE_GIT', `git ${args.join(' ')} failed: ${String(run.stderr).trim()}`);
};
