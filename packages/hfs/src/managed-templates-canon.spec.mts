// managed-templates-canon.spec.mts - every managed TypeScript file is a fixed point of the canon it ships with.
// `app check` requires a managed file byte for byte, and `app check --gate lint --fix` rewrites it to the canon's autofix output, so a
// render the autofix would change (a value import and a type import of one module left split, a merge laid out differently from
// Prettier) leaves an app that can never be green: sync reports HFS_MANAGED_FILE_DRIFT on the file lint just fixed. For the app
// declaration the spec renders the whole managed set (`renderRepo`, the very targets sync writes), lints every back-end and front-end
// TypeScript target with the real built canon with `fix: true` semantics, and asserts the autofix changes nothing and nothing remains
// to report.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ESLint } from 'eslint';
import type { Linter } from 'eslint';
import type { LockResult } from '../scaffold/app.mjs';
import { bundledPresets, renderRepo } from '../managed/index.mjs';
import { scaffoldApp } from '../scaffold/app.mjs';
import { addKind } from '../scaffold/add.mjs';
import { init } from '../runtime/scripts/api/git/init.mjs';
import { gitAdd, installTypeScript } from './helpers/hfs-cli-fixture.mjs';
import { mkdtemp } from './helpers/tmpdir.mjs';
import { loadHfs as loadBeHfs, starciBeConfig } from '../../eslint-canon-be/dist/index.js';
import { loadHfs as loadFeHfs, starciFeConfig } from '../../eslint-canon-fe/dist/index.js';
import { specPins } from './helpers/spec-pins.mjs';

const HFS = path.resolve(import.meta.dirname, '..');
const SIBLINGS = ['jest-preset', 'common', 'auth', 'mail', 'nest-kit'];
// test-world's installs carry @nestjs/cqrs, whose bus types the door rules compare.
const INSTALLS = [HFS, path.resolve(HFS, '..', 'test-world'), ...SIBLINGS.map((name) => path.resolve(HFS, '..', name))].map((dir) => path.join(dir, 'node_modules'));

const lockedOk = (root: string): LockResult => {
  fs.writeFileSync(path.join(root, 'package-lock.json'), '{}\n');
  return { ok: true };
};

/** Type-graph verdicts judge the fixture's partial installs, not the template (an app installs everything and runs them itself). */
const TYPE_GRAPH_RULES = new Set(['@typescript-eslint/no-unsafe-assignment', '@typescript-eslint/no-unsafe-member-access', '@typescript-eslint/no-unsafe-call', '@typescript-eslint/no-unsafe-return', '@typescript-eslint/no-unsafe-argument']);
const shippedCanon = (config: Linter.Config[]): Linter.Config[] => config.map((block) => (block.rules === undefined ? block : {
  ...block, rules: Object.fromEntries(Object.entries(block.rules).filter(([id]) => !TYPE_GRAPH_RULES.has(id))),
}));

const installBuilt = (root: string, name: string) => {
  for (const part of ['package.json', 'dist']) fs.cpSync(path.resolve(HFS, '..', name, part), path.join(root, 'node_modules', '@starci', name, part), { recursive: true });
};

const lintProject = (side: string) => {
  const paths: Record<string, string[]> | undefined = JSON.parse(fs.readFileSync(path.join(side, 'tsconfig.json'), 'utf8')).compilerOptions?.paths;
  const file = path.join(side, 'tsconfig.canon.json');
  fs.writeFileSync(file, JSON.stringify({ extends: './tsconfig.json', compilerOptions: {
    typeRoots: INSTALLS.map((dir) => path.join(dir, '@types')), types: ['node', 'jest'],
    ...(paths === undefined ? {} : { paths: { ...paths, '@starci/nest-kit': [path.resolve(HFS, '..', 'nest-kit', 'dist', 'index.d.ts')], '@starci/common': [path.join(side, '..', 'node_modules', '@starci', 'common')], '*': INSTALLS.map((dir) => path.join(dir, '*')) } }),
  } }));
  return file;
};

/** The starter connection names no provider; a table needs one. */
const addTable = (root: string) => {
  const file = path.join(root, 'hfs.json');
  const hfs = JSON.parse(fs.readFileSync(file, 'utf8'));
  hfs.sides.be.connections = hfs.sides.be.connections.map((connection: Record<string, unknown>) => ({ provider: 'postgres', ...connection }));
  fs.writeFileSync(file, `${JSON.stringify(hfs, null, 2)}\n`);
  addKind({ repoRoot: root, noun: 'table', name: 'widgets' });
};

/** How the app says people sign up (hfs.json sides.be.signUp), and for a direct one what its author writes (contexts/code/be/api-auth/sign-up-direct.yaml): the service of the sign-up in place of the mail's. */
const declareSignUp = (root: string, signUp: string) => {
  const file = path.join(root, 'hfs.json');
  const hfs = JSON.parse(fs.readFileSync(file, 'utf8'));
  hfs.sides.be.signUp = signUp;
  fs.writeFileSync(file, `${JSON.stringify(hfs, null, 2)}\n`);
  if (signUp !== 'direct') return;
  for (const name of ['index.ts', 'identity.module.ts']) {
    const own = path.join(root, 'be', 'src', 'modules', 'domain', 'identity', name);
    fs.writeFileSync(own, fs.readFileSync(own, 'utf8').replaceAll('IdentityEmailService', 'IdentitySignUpService').replaceAll('./identity-email.service', './sign-up.service'));
  }
};

for (const signUp of ['mail', 'direct']) test(`every managed TypeScript file of an app whose sign-up is ${signUp} is a fixed point of the canon`, { timeout: 600_000 }, async (t) => {
  const { root } = scaffoldApp({ name: 'demo', into: mkdtemp(t, 'starci-managed-canon-'), harness: { version: '1.1.0-alpha.3' }, pins: specPins({ version: '1.1.0-alpha.3' }), presets: bundledPresets(), lock: lockedOk, initGit: init });
  addTable(root);
  declareSignUp(root, signUp);
  gitAdd(installTypeScript(root));
  for (const name of SIBLINGS) installBuilt(root, name);
  // The machine's molds read the side's own tsconfig, not the canon one: what they compare types of has to be installed where an app installs it.
  fs.symlinkSync(path.resolve(HFS, '..', 'test-world', 'node_modules', '@nestjs'), path.join(root, 'node_modules', '@nestjs'), 'junction');
  const { targets } = await renderRepo(root, { presets: bundledPresets(), pins: specPins() });
  const managed = targets.filter((target) => /^(?:be|fe)\//u.test(target.path) && /\.(?:ts|tsx|mts)$/u.test(target.path) && target.mode !== 'block');
  // The render is what sync writes: put it on disk exactly as sync would, then judge the disk.
  for (const target of managed) {
    fs.mkdirSync(path.dirname(path.join(root, target.path)), { recursive: true });
    fs.writeFileSync(path.join(root, target.path), target.content);
  }
  const sides = [
    { name: 'be', files: managed.filter((target) => target.path.startsWith('be/')), canon: async (dir: string) => shippedCanon(await starciBeConfig({ hfs: loadBeHfs(pathToFileURL(path.join(dir, 'eslint.config.mjs')).href) }) as Linter.Config[]) },
    { name: 'fe', files: managed.filter((target) => target.path.startsWith('fe/')), canon: async (dir: string) => shippedCanon(starciFeConfig({ hfs: loadFeHfs(pathToFileURL(path.join(dir, 'eslint.config.mjs')).href) }) as Linter.Config[]) },
  ];
  const judged: string[] = [];
  const problems: string[] = [];
  for (const side of sides) {
    if (side.files.length === 0) continue;
    const dir = path.join(root, side.name);
    const eslint = new ESLint({ cwd: dir, overrideConfigFile: true, errorOnUnmatchedPattern: false, fix: true, overrideConfig: [
      ...await side.canon(dir), { files: ['**/*.{ts,tsx,mts}'], languageOptions: { parserOptions: { projectService: false, project: lintProject(dir), tsconfigRootDir: dir } } },
    ] });
    const results = await eslint.lintFiles(side.files.map((target) => target.path.slice(side.name.length + 1)));
    for (const result of results) {
      const rel = `${side.name}/${path.relative(dir, result.filePath).split(path.sep).join('/')}`;
      judged.push(rel);
      const target = side.files.find((candidate) => candidate.path === rel);
      if (result.output !== undefined && target !== undefined) problems.push(`${rel}: the canon autofix rewrites the render\n--- render\n${target.content}\n--- autofix\n${result.output}`);
      for (const message of result.messages) problems.push(`${rel}:${message.line} ${message.ruleId ?? 'parse'} ${message.message}`);
    }
  }
  assert.ok(managed.length > 0, 'an app manages TypeScript files');
  assert.equal(managed.some((target) => target.path.endsWith('/sign-up.service.ts')), signUp === 'direct');
  assert.deepEqual(managed.map((target) => target.path).filter((file) => !judged.includes(file)), [], 'every managed TypeScript file is judged');
  assert.deepEqual(problems, []);
});
