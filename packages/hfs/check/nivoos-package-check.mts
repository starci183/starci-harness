// nivoos-package-check.mts - the check of the nivoos packages in `starci app check` (`nivoos-package-missing`, contexts/app/stack.md): for each package
// hfs.json `sides.nivoos.packages` declares, `nivoos build <entry> --check --out <out>` run from the package folder with this Node, through the heavy governor
// (a `build` child of the step's parity port). The nivoos CLI type-checks the entry under the package's own tsconfig, loads it, builds the seed document in memory and
// fails when the committed seed document or secrets template differs from that fresh build. It runs inside the `checks` step, beside the project checks
// (check/project-checks.mts), wherever the hfs gate runs, and every package is judged on every run. The check includes the version guard (a cell, graph or agent whose content changed under
// the same version as the seed on origin/dev is refused, the instance's CELLS_VERSION_IMMUTABLE), so it must be what `build:modules` would say. The CLI and the SDK it loads are
// workspace packages or installed ones; the built output of a workspace one is made by the `prepare` step (prepare.mts), and the `checks` step is not judged when that failed.
// The CLI is the package's own dev dependency (`@starci/nivoos-cli`, or the package `nivoos`): resolved from packages/<name>/node_modules, then the app root's, by the `bin` its manifest names. When it is not
// installed the finding says how to add it, and nothing is run.
// Only this one form of the call is made. A CLI that refuses the call itself (refusedCall) has judged nothing: the finding says that the CLI and this harness do not speak the same verbs and
// which of the two to raise, never that the seed differs.
import fs from 'node:fs';
import path from 'node:path';
import { allChildren, childrenInTurn } from '../runtime/scripts/api/node/run-node.mjs';
import { nivoosPackagesOf, type NivoosPackage } from '../runtime/scripts/hfs/slot/nivoos-side.mjs';
import type { CheckFinding } from '../runtime/scripts/hfs/check/check.mjs';
import type { CommandRun } from './steps.mjs';

/** The finding of a nivoos package whose check failed or could not run. */
export const NIVOOS_PACKAGE_CHECK = 'HFS_NIVOOS_PACKAGE_CHECK';
/** The most lines of a red check's output its finding carries. */
const TAIL_LINES = 20;

/** The nivoos packages hfs.json declares at `repoRoot`, defaults applied; none when it declares none or cannot be read (the declaration shape is judged by the hfs structure pass). */
export function declaredNivoosPackages(repoRoot: string): NivoosPackage[] {
  try { return nivoosPackagesOf((JSON.parse(fs.readFileSync(path.join(repoRoot, 'hfs.json'), 'utf8')) as { sides?: unknown }).sides); } catch { return []; }
}

/** The packages that provide the `nivoos` bin: the published CLI first, then a package named for the bin. */
export const NIVOOS_CLI_PACKAGES: readonly string[] = ['@starci/nivoos-cli', 'nivoos'];

/** The script the `nivoos` bin of one CLI package installed under `modules` (a node_modules folder) names, or null when it is not installed there. */
function binOfPackage(modules: string, name: string): string | null {
  try {
    const folder = path.join(modules, ...name.split('/'));
    const manifest = JSON.parse(fs.readFileSync(path.join(folder, 'package.json'), 'utf8')) as { bin?: string | Record<string, string> };
    const bin = typeof manifest.bin === 'string' ? manifest.bin : manifest.bin?.['nivoos'];
    if (bin === undefined) return null;
    const file = path.join(folder, bin);
    return fs.existsSync(file) ? file : null;
  } catch { return null; }
}

/** The script the `nivoos` bin of an install at `modules` names, from whichever CLI package provides it; null when the CLI is not installed there. */
function binOf(modules: string): string | null {
  for (const name of NIVOOS_CLI_PACKAGES) {
    const file = binOfPackage(modules, name);
    if (file !== null) return file;
  }
  return null;
}

/** The nivoos CLI script for a package: its own node_modules first, then the app root's; null when neither holds it. */
export function nivoosCli(repoRoot: string, name: string): string | null {
  return binOf(path.join(repoRoot, 'packages', name, 'node_modules')) ?? binOf(path.join(repoRoot, 'node_modules'));
}

/** The Node warnings a `.ts` entry in a package without `"type": "module"` makes the CLI print: noise around the verdict, never part of it. */
const NODE_NOISE = /^(?:\(node:\d+\) |Reparsing as ES module|To eliminate this warning|\(Use `node --trace-warnings)/u;

/** The non-empty lines of a check's output, less the Node warnings. */
const linesOf = (text: string): string[] => text.split(/\r?\n/u).map((line) => line.trimEnd()).filter((line) => line.trim() !== '' && !NODE_NOISE.test(line));

/** The last TAIL_LINES of those lines, joined. */
const tailOf = (text: string): string => linesOf(text).slice(-TAIL_LINES).join('\n');

/** The arguments of the check of one package, as `nivoos` takes them. */
const callOf = (entry: NivoosPackage): readonly string[] => ['build', entry.entry, '--check', '--out', entry.out];

/** The exit of a `nivoos` whose command line it does not know (an unknown command or flag, a flag without its value); its first line says what. A package it judged exits 0 or 1. */
const USAGE_EXIT = 2;
/** The one line a `nivoos` prints, with exit 1, for a verb it has renamed. */
const RENAMED_VERB = /^nivoos \S.* is now `[^`]+`$/u;

/** Why the CLI refused the call itself and which side to raise, or null when it judged the package. */
function refusedCall({ status, stdout, stderr }: { readonly status: number | null; readonly stdout: string; readonly stderr: string }): { readonly said: string; readonly raise: string } | null {
  const [said = '', ...more] = linesOf(`${stderr}\n${stdout}`);
  if (status === USAGE_EXIT) return { said, raise: 'the CLI does not know this call: raise @starci/nivoos-cli (a workspace CLI: bring in the commit that knows it)' };
  if (status === 1 && more.length === 0 && RENAMED_VERB.test(said)) return { said, raise: 'the CLI has renamed the verb this harness calls: raise @starci/hfs' };
  return null;
}

/** The standalone front-end apps a package ships (`packages/<name>/workbench/<app>/package.json`), app-relative folders. */
export function workbenchFolders(repoRoot: string, name: string): string[] {
  const base = path.join(repoRoot, 'packages', name, 'workbench');
  try {
    return fs.readdirSync(base, { withFileTypes: true }).filter((entry) => entry.isDirectory() && fs.existsSync(path.join(base, entry.name, 'package.json'))).map((entry) => `packages/${name}/workbench/${entry.name}`).sort();
  } catch { return []; }
}

interface Locked { readonly version?: string; readonly integrity?: string; readonly optional?: boolean; readonly devOptional?: boolean }

/** The places of a lockfile, or of the record npm keeps of an install (node_modules/.package-lock.json), below node_modules; undefined when there is no such file. */
function lockedPlaces(file: string): ReadonlyMap<string, Locked> | undefined {
  try {
    const { packages = {} } = JSON.parse(fs.readFileSync(file, 'utf8')) as { packages?: Record<string, Locked> };
    return new Map(Object.entries(packages).filter(([place]) => place.startsWith('node_modules/')));
  } catch { return undefined; }
}

/** True when the app at `folder` has the dependencies its lockfile names installed: npm's own record of the install holds each at that version. Only an optional one may be absent. */
export function workbenchInstalled(repoRoot: string, folder: string): boolean {
  const at = path.join(repoRoot, folder);
  try {
    const manifest = JSON.parse(fs.readFileSync(path.join(at, 'package.json'), 'utf8')) as { dependencies?: object; devDependencies?: object };
    if (Object.keys({ ...manifest.dependencies, ...manifest.devDependencies }).length === 0) return true; // nothing to install
  } catch { return false; }
  const wanted = lockedPlaces(path.join(at, 'package-lock.json'));
  const held = lockedPlaces(path.join(at, 'node_modules', '.package-lock.json'));
  if (wanted === undefined || held === undefined) return false;
  return [...wanted].every(([place, lock]) => {
    const found = held.get(place);
    return found === undefined ? lock.optional === true || lock.devOptional === true : found.version === lock.version && found.integrity === lock.integrity;
  });
}

/**
 * Installs the dependencies of every workbench app of a package that lacks them (a fresh worktree has none), with `npm ci` and no install script, before the package is judged:
 * the CLI builds the workbench, so a missing install would be a false red. The folders still not installed afterwards (an install that failed), one message each.
 */
export async function ensureWorkbenchInstalls({ repoRoot, name, run, env }: { repoRoot: string; name: string; run: CommandRun; env: NodeJS.ProcessEnv }): Promise<{ folder: string; message: string }[]> {
  const failed: { folder: string; message: string }[] = [];
  for (const folder of workbenchFolders(repoRoot, name)) {
    if (workbenchInstalled(repoRoot, folder)) continue;
    if (!fs.existsSync(path.join(repoRoot, folder, 'package-lock.json'))) { failed.push({ folder, message: `${folder} has no package-lock.json, so what would be installed is not settled: commit one` }); continue; }
    // The install scripts of a workbench's packages stay off: npm reads the setting from its environment.
    const result = await run({ kind: 'install', label: `app check workbench install ${folder}`, cwd: path.join(repoRoot, folder), argv: ['npm', 'ci'], env: { ...env, npm_config_ignore_scripts: 'true' } });
    if (result.error !== undefined || result.status !== 0 || !workbenchInstalled(repoRoot, folder)) failed.push({ folder, message: result.error?.message ?? `npm exit ${String(result.status)}${tailOf(`${result.stdout}
${result.stderr}`) === '' ? '' : `
${tailOf(`${result.stdout}
${result.stderr}`)}`}` });
  }
  return failed;
}

/** What one package came to: its finding or findings when it is red, and its line. */
interface PackageAnswer { readonly findings: readonly CheckFinding[]; readonly line: string }

async function judgePackage({ repoRoot, run, env, entry }: { readonly repoRoot: string; readonly run: CommandRun; readonly env: NodeJS.ProcessEnv; readonly entry: NivoosPackage }): Promise<PackageAnswer> {
  const folder = `packages/${entry.name}`;
  const label = `  nivoos build --check ${entry.name}`;
  const red = (file: string, message: string): CheckFinding => ({ code: NIVOOS_PACKAGE_CHECK, level: 'error', path: file, message });
  const cli = nivoosCli(repoRoot, entry.name);
  if (cli === null) {
    return {
      findings: [red(`${folder}/package.json`, `the nivoos CLI is not installed for ${folder}: add "@starci/nivoos-cli" to the devDependencies of ${folder}/package.json (with the nivoos SDK it authors with) and run npm install, then \`nivoos ${callOf(entry).join(' ')}\` runs here (contexts/app/stack.md)`)],
      line: `${label}: red, the nivoos CLI is not installed`,
    };
  }
  const notInstalled = await ensureWorkbenchInstalls({ repoRoot, name: entry.name, run, env });
  if (notInstalled.length > 0) {
    return {
      findings: notInstalled.map(({ folder: workbench, message }) => red(`${workbench}/package.json`, `the dependencies of the workbench ${workbench} could not be installed, so nivoos build --check ${entry.name} was not judged: ${message}`)),
      line: `${label}: red, the workbench install failed (not judged)`,
    };
  }
  const result = await run({ kind: 'build', label: `app check nivoos build --check ${entry.name}`, cwd: path.join(repoRoot, folder), argv: [process.execPath, cli, ...callOf(entry)], env });
  const refused = result.error === undefined ? refusedCall(result) : null;
  if (refused !== null) {
    return {
      findings: [red(`${folder}/package.json`, `the nivoos CLI and this harness do not speak the same verbs, so ${folder} was not judged: \`nivoos ${callOf(entry).join(' ')}\` was refused (exit ${String(result.status)}: ${refused.said}); ${refused.raise}`)],
      line: `${label}: red, the nivoos CLI refused the call (not judged)`,
    };
  }
  const output = tailOf(`${result.stdout}\n${result.stderr}`);
  if (result.status === 0 && result.error === undefined) return { findings: [], line: `${label}: green (exit 0)${output === '' ? '' : `: ${output.split('\n').at(-1) ?? ''}`}` };
  const exit = result.error === undefined ? `exit ${String(result.status)}` : result.error.message;
  return {
    findings: [red(`${folder}/${entry.entry}`, `nivoos build --check ${entry.name} failed (${exit}): the package does not type-check or build, its committed ${entry.out}/ differs from a fresh build (\`npm run build\` in ${folder}, then commit the seed), or a cell, graph or agent changed content under a version the published seed already holds (raise the version)${output === '' ? '' : `\n${output}`}`)],
    line: `${label}: red (${exit})`,
  };
}

/** Runs the check of every declared nivoos package side by side (each writes in its own workbench alone): its findings and one line per package, `nivoos build --check <name>: green|red (exit n)`, in declaration order. */
export async function runNivoosPackageChecks({ repoRoot, run, env }: { repoRoot: string; run: CommandRun; env: NodeJS.ProcessEnv }): Promise<{ findings: CheckFinding[]; lines: string[] }> {
  const children = childrenInTurn();
  const answers = await allChildren(declaredNivoosPackages(repoRoot).map((entry) => () => children.of(() => judgePackage({ repoRoot, run, env, entry }))));
  children.end();
  const judged = answers.filter((answer) => answer !== undefined);
  return { findings: judged.flatMap((answer) => [...answer.findings]), lines: judged.map((answer) => answer.line) };
}
