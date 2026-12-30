// A small app of both sides whose lint can run: its canons select every source, declare no input across files and name the rules the machine leaves to lint. ESLint itself is the double
// of the spec; the machine, the rules, the cache and the plan are the real ones.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { TestContext } from 'node:test';
import type { LinterRunner, LinterSpec } from '../../lint/run.mjs';
import type { CommandStep, StepResult } from '../../runtime/scripts/api/node/plan.mjs';
import { bundledPresets } from '../../managed/index.mjs';
import { main } from '../../src/main.mjs';
import { appRepo, write } from '../helpers/check-cache-structure-support.mjs';
import { nativeCommand, orchestrateWith } from './orchestrate.mts';

const tsconfig = JSON.stringify({ compilerOptions: { target: 'ES2022', module: 'ESNext', moduleResolution: 'Bundler', jsx: 'preserve', skipLibCheck: true, noEmit: true, experimentalDecorators: true }, include: ['src/**/*', 'apps/**/*'] });
const SIDES = [['be', 'starciBeConfig', 'jwt-alg-pinned'], ['fe', 'starciFeConfig', 'no-dangerous-html']] as const;
/** A lint package as the cache reads one: a plugin whose rules a file of its own declares, so what each rule is made of can be followed. */
const PLUGIN = "import { rules } from './rules.mjs';\nconst plugin = { rules };\nexport default plugin;";
const rulesOf = (name: string): string => `export const rules = { '${name}': { create: () => ({}) } };\n`;
const canon = (side: string, factory: string, rule: string): string => [
  "import fs from 'node:fs';", PLUGIN,
  `export const loadHfs = (url) => JSON.parse(fs.readFileSync(new URL('../hfs.json', url), 'utf8')).sides.${side};`,
  `export const ${factory} = () => [{ ignores: ['**/__generated__/**'] }, { files: ['src/**/*.ts', 'apps/**/*.ts'], plugins: { 'starci-${side}': plugin }, rules: { 'starci-${side}/${rule}': 'error' } }];`,
  'export const crossFileInputs = [];', 'export const projectGraph = () => ({ byFile: {} });',
].join('\n');

const BASE: Record<string, string> = {
  'hfs.json': JSON.stringify({ hfs: 3, kind: 'app', project: 'demo', sides: { be: { apps: [{ name: 'core', kind: 'api' }] }, fe: { grammar: 'core', apps: [{ name: 'web', kind: 'next' }] } } }),
  'package.json': JSON.stringify({ name: 'demo', private: true }),
  '.gitignore': '__generated__/\nnode_modules/\ndist/\n',
  ...Object.fromEntries(SIDES.flatMap(([side, factory]) => [
    [`${side}/tsconfig.json`, tsconfig],
    [`${side}/eslint.config.mjs`, `import { loadHfs, ${factory} } from '@starci/eslint-canon-${side}';\nexport default [...${factory}({ hfs: loadHfs(import.meta.url) })];\n`],
  ])),
  'be/apps/core/src/main.ts': 'void 0;\n', 'be/apps/core/src/app.module.ts': 'export const AppModule = 1;\n',
  'fe/apps/web/package.json': JSON.stringify({ name: '@demo/web', private: true }),
};

/** The app with `files` beside its own, committed, and the packages a check resolves in it. */
export function lintApp(t: TestContext, files: Readonly<Record<string, string>>): string {
  const root = appRepo(t, { ...BASE, ...files });
  const install = (name: string, held: Record<string, string>): void => { for (const [file, text] of Object.entries(held)) write(root, `node_modules/${name}/${file}`, text); };
  install('jose', { 'package.json': JSON.stringify({ name: 'jose', version: '1.0.0', types: 'index.d.ts' }), 'index.d.ts': 'export declare function jwtVerify(token: string, key: unknown, options: unknown): Promise<unknown>;\n' });
  install('eslint', { 'package.json': JSON.stringify({ name: 'eslint', version: '9.0.0', bin: { eslint: 'bin.js' } }), 'bin.js': '' });
  for (const [side, factory, rule] of SIDES) install(`@starci/eslint-canon-${side}`, { 'package.json': JSON.stringify({ name: `@starci/eslint-canon-${side}`, type: 'module', exports: './index.mjs' }), 'index.mjs': canon(side, factory, rule), 'rules.mjs': rulesOf(rule) });
  install('@starci/eslint-grammar', { 'package.json': JSON.stringify({ name: '@starci/eslint-grammar', type: 'module', exports: './index.mjs' }), 'index.mjs': `${PLUGIN}\nexport const grammarConfig = () => [{ files: ['src/**/*.tsx'], plugins: { family: plugin }, rules: { 'family/marks-family': 'error' } }];\nexport const crossFileInputs = [];\n`, 'rules.mjs': rulesOf('marks-family') });
  // What the cache asks @starci/hfs installed beside a canon for: the view of the app's slots its rules are read against. A copy of its own in the app, never a link.
  install('@starci/hfs', {
    'package.json': JSON.stringify({ name: '@starci/hfs', type: 'module', exports: { '.': './index.mjs', './package.json': './package.json', './runtime/*': './runtime/*' } }),
    'index.mjs': 'export default {};\n',
    'runtime/scripts/hfs/view.mjs': 'const hfsView = (opened) => opened;\nexport const openHfsView = () => hfsView({});\n',
    'runtime/scripts/hfs/slots.mjs': 'export const createSlotResolver = () => ({});\nexport const ruleParams = () => ({});\nexport const openHfs = () => ({ manifest: {}, repo: {} });\n',
  });
  return root;
}

export interface LintAppReport {
  readonly exit: number;
  /** The linters that could not run. */
  readonly lintErrors: readonly string[];
  readonly findings: readonly { readonly code?: string | null; readonly rule?: string | null; readonly engine?: string; readonly path: string | null }[];
  /** The lines the run says beside its findings. */
  readonly predictions: readonly string[];
}

/** The files an ESLint run of this app is asked for, absolute: the whole side (`.`), or named in a list file or after the options. */
export function askedFiles(spec: LinterSpec): string[] {
  const named = spec.list ?? spec.args.filter((arg, at) => !arg.startsWith('-') && spec.args[at - 1] !== '--format');
  const files = named[0] === '.' ? fs.globSync(['src/**/*.ts', 'apps/**/*.ts'], { cwd: spec.cwd }).filter((file) => !file.includes('__generated__')) : named;
  return files.map((file) => path.join(spec.cwd, file));
}

/** The variables of the host without those that say a CI job: a fixture app is judged as on a developer's machine, whoever runs the spec.
 * With them a fresh CI run asks the fixture for a committed cache it cannot hold (HFS_CHECK_CACHE_MISSING). */
const withoutCi = (env: NodeJS.ProcessEnv): NodeJS.ProcessEnv => Object.fromEntries(Object.entries(env).filter(([name]) => name !== 'CI' && !name.startsWith('GITHUB_')));

/** One `app check` of the gates over `root`, through the verb itself, with ESLint as `lint` answers and each command as `command` runs it. */
export async function checkApp(root: string, gates: readonly string[], lint: LinterRunner, command: (step: CommandStep) => Promise<StepResult> = nativeCommand): Promise<LintAppReport> {
  let out = '', err = '';
  const exit = await main(['check', ...gates.flatMap((one) => ['--gate', one]), '--json'], {
    cwd: root, env: { ...withoutCi(process.env), STARCI_CACHE_HOME: path.join(root, 'node_modules', '.home') }, presets: bundledPresets(), runLinter: lint, orchestrate: orchestrateWith(command),
    stdout: (text) => { out += text; }, stderr: (text) => { err += text; },
  });
  assert.ok(out.startsWith('{'), err);
  const { eslint, ...report } = JSON.parse(out) as Omit<LintAppReport, 'exit' | 'lintErrors'> & { readonly eslint?: { readonly errors?: readonly string[] } };
  return { exit, lintErrors: eslint?.errors ?? [], ...report };
}
