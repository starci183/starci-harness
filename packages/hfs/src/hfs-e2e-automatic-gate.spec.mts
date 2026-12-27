// proves: HFS_E2E_IN_AUTOMATIC_GATE
// proves: HFS_E2E_IN_AUTOMATIC_GATE
import test from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { checkHfsWithoutConfig } from '../runtime/scripts/hfs/architecture/hfs.mjs';

const CODE = 'HFS_E2E_IN_AUTOMATIC_GATE';
const cleanFiles = {
  'package.json': JSON.stringify({
    private: true,
    scripts: {
      'test:unit': 'jest --selectProjects unit',
      'test:e2e': 'jest --selectProjects e2e',
    },
  }),
  '.husky/pre-push': 'npm run test:unit\n',
  '.github/workflows/ci.yml': 'on:\n  push:\n    branches: [main]\njobs:\n  unit:\n    steps:\n      - run: npm run test:unit\n',
};

function appFixture(t: TestContext, files: Record<string, string> = {}): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-e2e-gate-proof-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const declaration = JSON.stringify({
    hfs: 3, kind: 'app', project: 'proof', sides: { be: { apps: [{ name: 'api', kind: 'api' }] }, fe: { apps: [{ name: 'web', kind: 'next' }] } },
  });
  for (const [relative, content] of Object.entries({ 'hfs.json': declaration, ...cleanFiles, ...files })) {
    const target = path.join(root, ...relative.split('/'));
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
  }
  return root;
}

const automaticFindings = (root: string) => checkHfsWithoutConfig(root).violations
  .filter(item => item.ruleId === CODE);

test(`passes unit-only hooks and workflows, the e2e script run by hand`, t => {
  assert.deepEqual(automaticFindings(appFixture(t)), []);
});

test(`rejects e2e in an automatic hook (HFS_E2E_IN_AUTOMATIC_GATE)`, t => {
  const root = appFixture(t, { '.husky/pre-push': 'npm run test:e2e\n' });
  assert.ok(automaticFindings(root).some(item => item.ruleId === CODE && item.path === '.husky/pre-push'));
});

test(`rejects e2e in a pull-request workflow (HFS_E2E_IN_AUTOMATIC_GATE)`, t => {
  const root = appFixture(t, {
    '.github/workflows/ci.yml': 'on:\n  pull_request:\njobs:\n  e2e:\n    steps:\n      - run: npm run test:e2e\n',
  });
  assert.ok(automaticFindings(root).some(item => item.ruleId === CODE && item.path === '.github/workflows/ci.yml'));
});

for (const [trigger, on] of Object.entries({ workflow_dispatch: 'on:\n  workflow_dispatch:\n', schedule: "on:\n  schedule:\n    - cron: '0 3 * * *'\n", workflow_call: 'on:\n  workflow_call:\n' })) {
  for (const layer of ['e2e', 'integration', 'contract']) {
    test(`rejects ${layer} in a ${trigger} workflow: no workflow runs a world layer, whatever its trigger (HFS_E2E_IN_AUTOMATIC_GATE)`, t => {
      const root = appFixture(t, { '.github/workflows/world.yml': `${on}jobs:\n  world:\n    steps:\n      - run: npm run test:${layer}\n` });
      assert.deepEqual(automaticFindings(root).map(item => item.path), ['.github/workflows/world.yml']);
    });
  }
}


// The entry point can be innocently named. Only scripts reachable from an automatic root are restricted.
for (const layer of ['integration', 'e2e', 'contract']) {
  test(`rejects ${layer} behind an npm alias and a lifecycle script in a workflow`, t => {
    const scripts = { verify: 'npm run quality', quality: 'npm run verify', postquality: 'starci test ' + layer };
    const root = appFixture(t, {
      'package.json': JSON.stringify({ scripts }),
      '.github/workflows/extra.yml': 'on: workflow_dispatch\njobs:\n  check:\n    steps:\n      - run: npm run verify\n',
    });
    assert.ok(automaticFindings(root).some(item => item.path === 'package.json' && item.message.includes('postquality')));
  });
  test(`rejects ${layer} in the unit script even without a Jest config`, t => {
    const scripts = { test: 'npm run verify', verify: 'jest --selectProjects unit ' + layer };
    assert.ok(automaticFindings(appFixture(t, { 'package.json': JSON.stringify({ scripts }) })).length);
  });
}

test('npm test and hooks follow aliases while a manual script and an echo example stay inert', t => {
  const files = { '.husky/pre-push': 'npm test\n', 'package.json': JSON.stringify({ scripts: {
    test: 'jest --selectProjects unit', pretest: 'npm run verify', verify: 'starci test contract',
  } }) };
  assert.ok(automaticFindings(appFixture(t, files)).some(item => item.message.includes('verify')));
  const scripts = { test: 'jest --selectProjects unit', manual: 'starci test contract' };
  assert.deepEqual(automaticFindings(appFixture(t, {
    '.husky/pre-push': 'echo "npm run manual"\nnpm test\n', 'package.json': JSON.stringify({ scripts }),
  })), []);
});

test('install, prepare and lint-staged cannot reach a manual suite through another script', t => {
  for (const source of ['postinstall', 'precodegen', 'postbuild:modules', 'lint-staged']) {
    const scripts = { verify: 'npm run test:contract', ...(source === 'lint-staged' ? {} : { [source]: 'npm run verify' }) };
    const pkg = { scripts, ...(source === 'lint-staged' ? { 'lint-staged': { '*.ts': 'npm run verify' } } : {}) };
    assert.ok(automaticFindings(appFixture(t, { 'package.json': JSON.stringify(pkg) })).some(item => item.message.includes('verify')), source);
  }
});

test('only a workflow command runs a suite, including a quoted npm action after package options', t => {
  const workflow = (run: string) => 'on: workflow_dispatch\njobs:\n  check:\n    steps:\n      - name: Example npm run test:e2e\n        run: ' + JSON.stringify(run) + '\n';
  const scripts = { quality: 'node check.js', postquality: 'starci test contract', 'contract:emit': 'starci app emit' };
  const check = (run: string) => automaticFindings(appFixture(t, {
    'package.json': JSON.stringify({ scripts }),
    '.github/workflows/extra.yml': workflow(run),
  }));
  assert.deepEqual(check('echo "npm run test:e2e" && npm run contract:emit'), []);
  assert.ok(check('npm run --prefix . "quality"').some(item => item.message.includes('postquality')));
  assert.ok(check('npm --silent exec -- starci test integration').some(item => item.path === '.github/workflows/extra.yml'));
});

test('check each Jest invocation reached through a script, including an alias with no project', t => {
  const check = (quality: string) => automaticFindings(appFixture(t, {
    'be/jest.config.js': 'module.exports = {};\n',
    'package.json': JSON.stringify({ scripts: { test: 'npm run quality', quality } }),
  }));
  assert.deepEqual(check('jest --selectProjects=unit && echo "jest --selectProjects e2e"'), []);
  assert.deepEqual(check('eslint be/src/tests/integration/spec.ts && jest --selectProjects "unit"'), []);
  assert.ok(check('jest --selectProjects unit && npx jest --ci').some(item => item.message.includes('quality')));
  assert.ok(check('jest --selectProjects unit contract').length);
});

test('workflow and hook aliases use the selected package, including its own npm lifecycle', t => {
  const check = (run: string, cwd = '.', hook = '') => automaticFindings(appFixture(t, {
    'package.json': JSON.stringify({ workspaces: ['packages/*'], scripts: { quality: 'echo root', verify: 'npm run quality' } }),
    'packages/sdk/package.json': JSON.stringify({ name: '@app/sdk', scripts: { quality: 'npm run verify', verify: 'echo sdk', postverify: 'starci test integration' } }),
    'packages/web/package.json': JSON.stringify({ name: 'web', scripts: { quality: 'jest --selectProjects unit', dormant: 'starci test contract' } }),
    '.husky/pre-push': hook,
    '.github/workflows/check.yml': 'jobs:\n  check:\n    defaults:\n      run:\n        working-directory: ' + cwd + '\n    steps:\n      - run: ' + JSON.stringify(run) + '\n',
  }));
  for (const command of ['npm --prefix packages/sdk run quality', 'npm run -w @app/sdk quality', 'npm run quality --workspace=packages/sdk', 'npm run quality --workspaces', 'cd packages/sdk && npm run quality']) {
    assert.ok(check(command).some(item => item.path === 'packages/sdk/package.json' && item.message.includes('postverify')), command);
  }
  assert.ok(check('npm run --prefix . quality', 'packages/sdk').length);
  assert.ok(check('echo ok', '.', 'npm run quality -w @app/sdk').length);
  assert.deepEqual(check('npm run --prefix . quality && npm run quality -- --workspace=@app/sdk'), []);
  assert.deepEqual(check('npm -w web run quality && npm --prefix packages/web run quality'), []);
});

test('workspace install lifecycle scripts cannot run a manual suite', t => {
  for (const name of ['postinstall', 'prepare']) {
    const root = appFixture(t, {
      'package.json': JSON.stringify({ workspaces: ['packages/*'] }),
      'packages/sdk/package.json': JSON.stringify({ name: 'sdk', scripts: { [name]: 'npm run smoke', smoke: 'starci test integration' } }),
    });
    assert.ok(automaticFindings(root).some(item => item.path === 'packages/sdk/package.json' && item.message.includes('smoke')), name);
  }
});

test('explicit test runners respect the manual tree and forwarded unit selection', t => {
  const check = (run: string) => automaticFindings(appFixture(t, {
    'be/jest.config.js': 'module.exports = {};\n',
    'package.json': JSON.stringify({ scripts: { verify: 'jest' } }),
    '.husky/pre-push': run,
  }));
  for (const command of ['node --test be/src/tests/integration/a.test.js', 'npx vitest run be/src/tests/e2e', 'npm run verify -- --selectProjects integration']) {
    assert.ok(check(command).length, command);
  }
  assert.deepEqual(check('npm run verify -- --selectProjects unit'), []);
  assert.deepEqual(check('eslint be/src/tests/e2e && echo "node --test be/src/tests/integration/test.js"'), []);
  assert.ok(check('npm run verify -- --selectProjects unit && npm run verify').length);
});

test('explicit package installs follow their lifecycle even outside declared workspaces', t => {
  for (const run of ['npm --prefix tools/sdk ci', 'npm install --prefix tools/sdk', 'cd tools/sdk && npm ci']) {
    assert.ok(automaticFindings(appFixture(t, {
      '.husky/pre-push': run,
      'tools/sdk/package.json': JSON.stringify({ scripts: { prepare: 'starci test contract' } }),
    })).some(item => item.path === 'tools/sdk/package.json' && item.message.includes('prepare')), run);
  }
});

test('an automatic script cannot resolve a package through a link outside the application', t => {
  const external = appFixture(t);
  const root = appFixture(t, { '.husky/pre-push': 'npm --prefix other run test:unit' });
  fs.symlinkSync(external, path.join(root, 'other'), 'junction');
  assert.ok(automaticFindings(root).some(item => item.message.includes('Cannot resolve')));
});

test('Node options before the Jest entry keep manual projects out of automatic commands', t => {
  const check = (command: string) => automaticFindings(appFixture(t, { '.husky/pre-push': command }));
  const entry = './node_modules/jest/bin/jest.js';
  for (const command of [
    'node --experimental-vm-modules ' + entry + ' --selectProjects integration',
    'node --max-old-space-size=4096 ' + entry + ' --selectProjects contract',
    'node --max-old-space-size=4096 ' + entry + ' --selectProjects=contract',
    'node --require ./setup.cjs --import ./init.mjs -- ' + entry + ' --selectProjects e2e',
    'node --max-old-space-size 2048 ./node_modules/starci-harness/dist/main.js test contract',
  ]) assert.ok(check(command).some(item => item.path === '.husky/pre-push'), command);
  assert.deepEqual(check('node --experimental-vm-modules ' + entry + ' --selectProjects unit'), []);
  assert.deepEqual(check('node --require ./jest.js ./tools/report.js --selectProjects integration'), []);
  assert.deepEqual(check('node -e "console.log(1)" ' + entry + ' --selectProjects integration'), []);
});

test('npm forwards arguments through the last command of each alias, keeping distinct calls and lifecycle scripts separate', t => {
  const check = (command: string, scripts: Record<string, string>) => automaticFindings(appFixture(t, {
    '.husky/pre-push': command, 'package.json': JSON.stringify({ scripts }),
  }));
  const scripts = { qa: 'starci test', outer: 'echo ready && npm run qa', nested: 'npm run outer --' };
  for (const command of ['npm run qa -- integration', 'npm run qa -- unit && npm run qa -- contract', 'npm run nested -- e2e']) {
    assert.ok(check(command, scripts).some(item => item.message.includes('qa')), command);
  }
  assert.deepEqual(check('npm run nested -- unit', scripts), []);
  assert.deepEqual(check('npm run qa -- integration', { preqa: 'starci test', qa: 'echo done', postqa: 'starci test' }), []);
  assert.deepEqual(check('npm run qa -- integration', { qa: 'starci test && echo done' }), []);
  assert.deepEqual(check('npm run qa -- "hello && starci test integration"', { qa: 'echo done' }), []);
  assert.deepEqual(check('npm run qa -- unit', { qa: 'npm run inner -- more', inner: 'npm run qa -- again' }), []);
});
