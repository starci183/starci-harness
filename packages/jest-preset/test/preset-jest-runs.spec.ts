import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { OPTIONS, distPath, proofRepo, removeTree, require } from './preset-fixture.ts';
import { node } from './spawn.ts';

// Every case has a scratch repository of its own: two run at a time.
describe('real jest runs of the proof projects', { concurrency: 2 }, () => {
for (const world of [false, true]) test(`jest executes selected integration, e2e and contract specs on both runs (world: ${world})`, async () => {
  const { root, be, put } = proofRepo();
  try {
    for (const name of ['integration', 'e2e', 'contract']) put(`src/tests/${name}/proof/pass.${name}-spec.ts`, 'const value: number = 42; test("proof", () => expect(value).toBe(42));\n');
    if (world) {
      put('state.json', JSON.stringify({ version: 2, slots: [{}] }));
      put('src/tests/world/global-setup.ts', `export default () => { process.env.STARCI_TEST_WORLD_STATE = ${JSON.stringify(path.join(be, 'state.json'))}; };\n`);
    }
    put('src/tests/integration/proof/unrelated.integration-spec.ts', 'test("other", () => { throw Error("out of scope"); });\n');
    // Resolve peer modules from this spec's install, preserving the preset's transform settings.
    put('jest.config.js', `const config = require(${JSON.stringify(distPath('index.js'))}).starciJestConfig(${JSON.stringify(OPTIONS)})
for (const project of config.projects) {
  delete project.preset
  for (const entry of Object.values(project.transform)) entry[0] = require.resolve(entry[0])
}
module.exports = config
`);
    const jestPackage = require.resolve('jest/package.json');
    for (let round = 0; round < 2; round += 1) {
      const result = await node([path.join(path.dirname(jestPackage), 'bin', 'jest.js'), '--selectProjects', 'integration', 'e2e', 'contract', '--testPathPattern=pass[.]', '--runInBand', '--ci', '--json', '--outputFile', path.join(be, 'report.json'), '--cacheDirectory', path.join(be, '.jest-cache')], {
        cwd: be, env: { ...process.env, NODE_PATH: path.dirname(path.dirname(jestPackage)) }, timeout: 120_000,
      });
      assert.equal(result.status, 0, result.stdout + result.stderr);
      const report: { numPassedTestSuites: number; numPassedTests: number } = JSON.parse(fs.readFileSync(path.join(be, 'report.json'), 'utf8'));
      assert.equal(report.numPassedTestSuites, 3);
      assert.equal(report.numPassedTests, 3);
      assert.doesNotMatch(result.stderr, /cached|saved by the cache/);
      assert.equal(fs.existsSync(path.join(root, '.starcistacks/cache/test')), false);
    }
  } finally {
    removeTree(root);
  }
});

/** A contract spec of a made-up provider: its own stand-in for `useSandbox`, which leaves the test unrun without the address. */
const CONTRACT_SPEC = `const useSandbox = (spec) => spec.keys.every((key) => process.env[key]);
const ready = useSandbox({ keys: ['PAY_SANDBOX_URL', 'PAY_SANDBOX_KEY'] });
(ready ? test : test.skip)('the provider answers', () => expect(1).toBe(1));
`;
/** Red on its first try, green on the retry. */
const FLAKY_SPEC = `jest.retryTimes(1);
let tries = 0;
test('the second try passes', () => expect(++tries).toBe(2));
`;

test('contract specs run again for the same account and for another, missing sandboxes and retries stay visible', async () => {
  const { root, be, put } = proofRepo();
  try {
    fs.mkdirSync(path.join(root, '.starcistacks'), { recursive: true });
    put('src/tests/contract/pay/charge.contract-spec.ts', CONTRACT_SPEC);
    put('src/tests/integration/flaky/late.integration-spec.ts', FLAKY_SPEC);
    put('jest.config.js', `const config = require(${JSON.stringify(distPath('index.js'))}).starciJestConfig(${JSON.stringify(OPTIONS)})
for (const project of config.projects) {
  delete project.preset
  for (const entry of Object.values(project.transform)) entry[0] = require.resolve(entry[0])
}
module.exports = config
`);
    const jestPackage = require.resolve('jest/package.json');
    const run = async (kind: string, sandbox: Record<string, string> = {}): Promise<string> => {
      const result = await node([path.join(path.dirname(jestPackage), 'bin', 'jest.js'), '--selectProjects', kind, '--ci', '--cacheDirectory', path.join(be, '.jest-cache')], {
        cwd: be, env: { ...process.env, PAY_SANDBOX_URL: '', PAY_SANDBOX_KEY: '', ...sandbox, NODE_PATH: path.dirname(path.dirname(jestPackage)) }, timeout: 120_000,
      });
      return result.stdout + result.stderr;
    };
    const records = (kind: string): string => {
      const folder = path.join(root, '.starcistacks', 'cache', 'test', kind);
      return fs.existsSync(folder) ? fs.readdirSync(folder).map((file) => fs.readFileSync(path.join(folder, file), 'utf8')).join('') : '';
    };
    const sandbox = { PAY_SANDBOX_URL: 'https://sandbox.pay.test', PAY_SANDBOX_KEY: 'sk_test_first' };
    const unset = await run('contract');
    assert.match(unset, /skipped be\/src\/tests\/contract\/pay\/charge\.contract-spec\.ts {2}\(no sandbox\)/, unset);
    assert.equal(records('contract'), '', 'a skipped spec is not green');
    assert.match(await run('contract', sandbox), /ran {5}be\/src\/tests\/contract\/pay\/charge/);
    for (const account of [sandbox, { ...sandbox, PAY_SANDBOX_KEY: 'sk_test_second' }]) {
      assert.match(await run('contract', account), /ran {5}be\/src\/tests\/contract\/pay\/charge/);
      assert.equal(records('contract'), '');
    }
    const flaky = await run('integration');
    assert.match(flaky, /FAILED {2}be\/src\/tests\/integration\/flaky\/late/, flaky);
    assert.equal(records('integration'), '', 'a file that passed on its retry is not recorded');
  } finally {
    removeTree(root);
  }
});
});
