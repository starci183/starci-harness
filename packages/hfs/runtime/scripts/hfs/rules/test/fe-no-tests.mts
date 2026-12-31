// fe-no-tests.mts - FE_NO_TESTS (`fe-no-tests`): a front-end repository has no tests by standard. There is no exception: a spec
// anywhere in a front-end repository is a finding, `scripts/` included.
//   - a tracked test file: `*.spec.*`, `*.test.*`, `*-spec.*` (also `*.e2e-spec.*`);
//   - a tracked test directory: `e2e/`, `__tests__/`, `__mocks__/` or `test-support/`;
//   - a tracked test-tool file: `vitest.*`, `jest.*`, `playwright.*` (config, setup, workspace), `cypress.config.*`, `tsconfig.e2e.json`, `e2e.yml`;
//   - a test script in a package.json: a script named `test`, `test:*` (or with a pre/post prefix), or one that runs a test runner;
//   - a test dependency in a package.json: a test runner, a test environment, testing-library or an axe package.
// The check reads the tracked tree and the manifests only. One finding per path (a manifest: one per script or dependency), and it is
// the only finding of a test file: the slot check leaves these paths to it (isFeTestPath).
import { shellCommands } from '../../../lib/dockerfile.mjs';
import { found, readJson } from '../read.mjs';
import type { Parsed } from '../rule-types.mjs';

export const FE_NO_TESTS = 'FE_NO_TESTS';
const SPEC_FILE = /(?:\.(?:spec|test)|-spec)\.[cm]?[jt]sx?$/;
const TEST_DIRECTORY = /(?:^|\/)(?:e2e|__tests__|__mocks__|test-support)\//;
const TEST_TOOL_FILE = /(?:^|\/)(?:(?:vitest|jest|playwright)\.[^/]+|cypress\.config\.[^/]+|tsconfig\.e2e\.json|e2e\.ya?ml)$/;
const TEST_SCRIPT_NAME = /^(?:pre|post)?test(?::|$)/;
const RUNNER = /^(?:vitest|jest|playwright|cypress|mocha)(?:@[^/]+)?$/u;
const NODE_RUNNER = /(?:^|\/)node_modules\/(?:\.bin\/(?:vitest|jest|playwright|mocha|cypress)|(?:jest|jest-cli)\/bin\/jest\.js|vitest\/vitest\.mjs|(?:@playwright\/test|playwright)\/cli\.js|mocha\/bin\/(?:_?mocha|mocha\.js)|cypress\/bin\/cypress)$/u;
const NODE_VALUE = /^(?:-r|--require|--import|--loader|--experimental-loader|--conditions|-C|--env-file)$/u;

/** Only a command or Node's entry point runs a tool. Words in data, messages and script arguments are inert. */
function runsTests(words: string[]): boolean {
  let at = 0;
  while (at < words.length) {
    const word = (words[at++] ?? '').replaceAll('\\', '/');
    const tool = word.slice(word.lastIndexOf('/') + 1).replace(/\.(?:cmd|exe)$/iu, '');
    if (/^[A-Za-z_]\w*=/u.test(word) || /^(?:env|cross-env|exec|then|do|if|!)$/u.test(tool)) continue;
    if (/^(?:npx|pnpm|yarn|bunx)$/u.test(tool) || (tool === 'npm' && words[at] === 'exec')) {
      if (words[at] === 'exec' || words[at] === 'dlx') at += 1;
      while (words[at]?.startsWith('-')) at += /^(?:-p|--package)$/u.test(words[at] ?? '') ? 2 : 1;
      continue;
    }
    if (tool !== 'node') return RUNNER.test(tool) || NODE_RUNNER.test(word);
    while (at < words.length) {
      const arg = words[at++] ?? '';
      if (arg === '--test') return true;
      if (/^(?:-e|-p|--eval|--print|--check|-c)$/u.test(arg)) return false;
      if (arg === '--' || !arg.startsWith('-')) return NODE_RUNNER.test((arg === '--' ? words[at] ?? '' : arg).replaceAll('\\', '/'));
      if (NODE_VALUE.test(arg)) at += 1;
    }
  }
  return false;
}
const TEST_DEPENDENCY_SOURCE = String.raw`^(?:vitest|@vitest\/.+|playwright|playwright-core|@playwright\/.+|jest|@jest\/.+|ts-jest|babel-jest|@types\/jest|jest-[\w-]+|mocha|@types\/mocha|cypress|@testing-library\/.+|jsdom|@types\/jsdom|happy-dom|axe-core|@axe-core\/.+|vitest-axe|@starci\/(?:vitest|jest|playwright)-preset)$`;
const TEST_DEPENDENCY = new RegExp(TEST_DEPENDENCY_SOURCE);
export const DEPENDENCY_SECTIONS = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'];

/** True for a path FE_NO_TESTS owns: a spec file, a test directory or a test-tool file. */
export const isFeTestPath = (file: string) => SPEC_FILE.test(file) || TEST_DIRECTORY.test(file) || TEST_TOOL_FILE.test(file);

function testPathFinding(file: string) {
  let what = 'test tooling';
  if (SPEC_FILE.test(file)) what = 'a test file';
  else if (TEST_DIRECTORY.test(file)) what = 'inside a test directory';
  return found(FE_NO_TESTS, file, `${file} is ${what}; a front-end repository has no tests, no test tooling and no exception: delete it`);
}

function testDependencyFindings(file: string, pkg: Parsed) {
  const findings = [];
  for (const section of DEPENDENCY_SECTIONS) {
    for (const name of Object.keys(pkg[section] ?? {})) {
      if (TEST_DEPENDENCY.test(name)) findings.push(found(FE_NO_TESTS, file, `${file} ${section} names ${name}, a test dependency; a front-end repository has no tests: delete the dependency`));
    }
  }
  return findings;
}

function packageTestFindings(repoRoot: string, file: string) {
  if (file !== 'package.json' && !file.endsWith('/package.json')) return [];
  if (file.includes('node_modules/')) return [];
  const pkg = readJson(repoRoot, file);
  if (!pkg || typeof pkg !== 'object') return [];
  const findings = [];
  for (const [name, command] of Object.entries<Parsed>(pkg.scripts ?? {})) {
    if (TEST_SCRIPT_NAME.test(name) || shellCommands(String(command), true).some(runsTests)) findings.push(found(FE_NO_TESTS, file, `${file} script ${name} is a test script (${String(command).slice(0, 80)}); a front-end repository has no tests: delete the script`));
  }
  findings.push(...testDependencyFindings(file, pkg));
  return findings;
}

/** The findings of `fe-no-tests` over the tracked paths `files` of a front-end repository at `repoRoot`. */
export function feNoTestsFindings({ repoRoot, files }: { repoRoot: string; files: string[] }) {
  const findings = [];
  for (const file of files) {
    if (isFeTestPath(file)) {
      findings.push(testPathFinding(file));
      continue;
    }
    findings.push(...packageTestFindings(repoRoot, file));
  }
  return findings;
}
