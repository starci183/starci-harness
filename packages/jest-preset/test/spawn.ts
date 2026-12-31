import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';

/** A finished child process, in the fields of `spawnSync` the specs read. */
export interface Ran { status: number | null; signal: NodeJS.Signals | null; stdout: string; stderr: string; error: Error | undefined }

/**
 * Runs Node with `args` without blocking the spec file, so that independent cases run side by side. The child and what it
 * starts keep V8's compile cache in the run's temporary folder: every jest process then loads typescript and ts-jest once compiled.
 */
export function node(args: string[], options: { cwd: string; env?: NodeJS.ProcessEnv; timeout: number }): Promise<Ran> {
  const env = { NODE_COMPILE_CACHE: path.join(os.tmpdir(), 'jest-preset-compile-cache'), ...(options.env ?? process.env) };
  return new Promise((done) => {
    const child = execFile(process.execPath, args, { cwd: options.cwd, env, timeout: options.timeout, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }, (error, stdout, stderr) => {
      const exited = typeof error?.code === 'number';
      done({ status: error === null ? 0 : exited ? Number(error.code) : null, signal: error?.signal ?? null, stdout, stderr, error: error === null || exited ? undefined : error });
    });
    // As spawnSync does: the child reads an end of input, never an open pipe.
    child.stdin?.end();
  });
}
