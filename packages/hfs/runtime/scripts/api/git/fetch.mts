// fetch.mts — `git fetch <args>`: the commits of a remote's ref brought into the repository.
import { runGit, type GitOptions, type GitResult } from './lib.mjs';

/** The spawn result {status, stdout, stderr, error} of `git fetch ...args`; options are runGit's (cwd or dir, config, timeout, maxBuffer, input, encoding, env, git). */
export const fetch = (args: readonly string[] = [], options: GitOptions = {}): GitResult => runGit(['fetch', ...args], options);
