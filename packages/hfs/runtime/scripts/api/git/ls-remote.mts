// ls-remote.mts — `git ls-remote <args>`: the refs a remote holds now, asked over its transport.
import { runGit, type GitOptions, type GitResult } from './lib.mjs';

/** The spawn result {status, stdout, stderr, error} of `git ls-remote ...args`; options are runGit's (cwd or dir, config, timeout, maxBuffer, input, encoding, env, git). */
export const lsRemote = (args: readonly string[] = [], options: GitOptions = {}): GitResult => runGit(['ls-remote', ...args], options);
