// structure-rest-node.mts - the transport of check-cache-structure-support.mts, its children started side by side. The pass hands every analysis of its
// sides over at once, and the CLI's pool runs them together; `analysisNode` there waits for each child on the spec's one thread, so they run one by one.
import { execFile } from 'node:child_process';
import type { HeavyNodeRun } from '../../runtime/scripts/api/node/run-node.mjs';
import { runPass, type RunOptions } from './check-cache-structure-support.mjs';

/** The analyses of a side and the rules run in their real child, not waited for on the thread; whatever else the pass starts is answered by `other` (an empty emit). */
export const analysisNodeParallel = (other: HeavyNodeRun = async () => ({ status: 0, signal: null, stdout: '', stderr: '' })): HeavyNodeRun => (request) => {
  if (!/(?:side-analysis|structure-judge)-worker\.mjs$/u.test(request.args[0] ?? '')) return other(request);
  return new Promise((resolve) => {
    execFile(process.execPath, [...request.args], { cwd: request.cwd, env: request.env ?? process.env, maxBuffer: request.maxBuffer, encoding: 'utf8', windowsHide: true }, (error, stdout, stderr) => {
      // as spawnSync answers: an exit status is a result of its own, `error` only says the child could not run to one
      const status = error === null ? 0 : typeof error.code === 'number' ? error.code : null;
      resolve({ status, signal: error?.signal ?? null, stdout, stderr, ...(error !== null && status === null && !error.signal ? { error: error as NodeJS.ErrnoException } : {}) });
    });
  });
};

/** `runPass` over that transport. */
export const runPassParallel = (root: string, options: RunOptions = {}): ReturnType<typeof runPass> => runPass(root, { execute: analysisNodeParallel(), ...options });
