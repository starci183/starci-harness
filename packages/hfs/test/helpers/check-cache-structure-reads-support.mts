// check-cache-structure-reads-support.mts - what the structure-cache specs of the reads and the side key add to the shared fixture (check-cache-structure-support.mts):
// children that are waited for without blocking, so the analyses a pass hands over at once run side by side as they do under the CLI's runner; one warmed app per
// spec file, copied for each case that starts after the first pass; and the app of the reads specs.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import { after, type TestContext } from 'node:test';
import { git } from '../../cache/git.mjs';
import type { HeavyNodeRequest, HeavyNodeRun } from '../../runtime/scripts/api/node/run-node.mjs';
import { appRepo, FILES, runPass as runPassAs, write, type RunOptions } from './check-cache-structure-support.mjs';
import { mkdtemp } from './tmpdir.mjs';

/** `node <args>` of a request, not blocking the thread. */
export const runAside: HeavyNodeRun = (request: HeavyNodeRequest) => new Promise((resolve) => {
  execFile(process.execPath, [...request.args], { cwd: request.cwd, env: request.env ?? process.env, maxBuffer: request.maxBuffer, encoding: 'utf8', windowsHide: true }, (error, stdout, stderr) => {
    const code = error?.code;
    resolve({ status: error === null ? 0 : typeof code === 'number' ? code : null, signal: error?.signal ?? null, stdout, stderr, error: typeof code === 'string' ? error as NodeJS.ErrnoException : undefined });
  });
});

/** `analysisNode` of the shared fixture, with the analysis and rules children side by side. */
export const parallelNode = (other: HeavyNodeRun = async () => ({ status: 0, signal: null, stdout: '', stderr: '' })): HeavyNodeRun => async (request) =>
  (/(?:side-analysis|structure-judge)-worker\.mjs$/u.test(request.args[0] ?? '') ? runAside(request) : other(request));

/** `runPass` of the shared fixture over `parallelNode`, unless the case brings its own transport. */
export const runPass = (root: string, options: RunOptions = {}): ReturnType<typeof runPassAs> => runPassAs(root, { execute: parallelNode(), ...options });

/**
 * The app `make` writes, after one `first` pass, a copy of its own (files, times, git and cache) for each case that asks, with what that pass answered. The pass runs
 * once, for the first case that asks; a failure to make it fails each that asks. Call it at the top of a spec file: the app goes when the file's run ends.
 * A copy lies in a folder of another name, which is the app's name to the check (no origin remote): compare no findings across copies.
 */
export function warmed<T>(make: (t: TestContext) => string, first: (root: string) => Promise<T>): (t: TestContext) => Promise<{ root: string; first: T }> {
  const cleanups: (() => unknown)[] = [];
  after(async () => { for (const cleanup of cleanups) await cleanup(); });
  let made: Promise<{ template: string; answer: T }> | undefined;
  return async (t) => {
    made ??= (async () => {
      const template = make({ after: (fn: () => unknown) => { cleanups.push(fn); } } as unknown as TestContext);
      return { template, answer: await first(template) };
    })();
    const { template, answer } = await made;
    const root = mkdtemp(t, 'hfs-structure-cache-');
    fs.cpSync(template, root, { recursive: true, preserveTimestamps: true });
    return { root, first: structuredClone(answer) };
  };
}

export const manifest = (version: string): string => JSON.stringify({ name: 'app', private: true, scripts: { codegen: 'node codegen.mjs' }, dependencies: { used: version, unused: version } });
export const lock = (used: string, unused: string): string => JSON.stringify({ lockfileVersion: 3, packages: { '': {}, 'node_modules/typescript': { version: '5.9.3' }, 'node_modules/used': { version: used, integrity: `sha512-u${used}` }, 'node_modules/unused': { version: unused, integrity: `sha512-n${unused}` } } });
export const APP: Readonly<Record<string, string>> = {
  ...FILES,
  'package.json': manifest('1'), 'package-lock.json': lock('1.0.0', '1.0.0'),
  'be/src/uses.ts': "import { used } from 'used';\nexport const uses: number = used;\n",
};

/** The app of the reads specs: `APP` with the two packages its lockfile names installed. */
export function app(t: TestContext): string {
  const root = appRepo(t, APP);
  for (const name of ['used', 'unused']) {
    write(root, `node_modules/${name}/package.json`, JSON.stringify({ name, version: '1.0.0', types: 'index.d.ts' }));
    write(root, `node_modules/${name}/index.d.ts`, `export declare const ${name}: number;\n`);
  }
  return root;
}

/** The analyses one pass started. */
export async function started(root: string): Promise<string[]> {
  git(root, ['add', '-A']);
  const labels: string[] = [];
  const child = parallelNode();
  const execute: HeavyNodeRun = async (request) => { labels.push(request.label); return child(request); };
  await runPass(root, { execute, realMachine: true });
  return labels.filter((label) => /machine|unused-symbol/u.test(label)).map((label) => label.replace('app check hfs ', '')).sort();
}
export const ALL = ['machine be', 'machine fe', 'unused-symbol be', 'unused-symbol fe'];

/** The contract workers one pass started. */
export async function emitted(root: string): Promise<string[]> {
  git(root, ['add', '-A']);
  const labels: string[] = [];
  const child = parallelNode((request) => runAside({ ...request, env: request.env ?? {} }));
  await runPass(root, { execute: async (request) => { labels.push(request.label); return child(request); } });
  return labels.filter((label) => label.startsWith('app emit')).map((label) => label.replace('app emit ', '')).sort();
}
