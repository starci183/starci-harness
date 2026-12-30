// log.mts — `git log <args>`: the commits a revision range holds, with what each one changed when a diff option asks for it.
import { runGit, type GitOptions, type GitResult } from './lib.mjs';

/** The spawn result {status, stdout, stderr, error} of `git log ...args`; options are runGit's (cwd or dir, config, timeout, maxBuffer, input, encoding, env, git). */
export const log = (args: readonly string[] = [], options: GitOptions = {}): GitResult => runGit(['log', ...args], options);
