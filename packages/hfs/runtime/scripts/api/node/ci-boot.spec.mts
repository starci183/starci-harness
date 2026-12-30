// CI composes the ordinary app modules and the declared command roots through the CLI, without GitHub custody or a check session.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test, { type TestContext } from 'node:test';
import type { CommandStep } from './plan.mjs';
import { main } from '../../../../src/main.mjs';
import { orchestrateWith, outcomeStep } from '../../../../test/fixtures/orchestrate.mts';
import { gitAdd } from '../../../../test/helpers/hfs-cli-fixture.mjs';
import { mkdtemp } from '../../../../test/helpers/tmpdir.mjs';

function app(t: TestContext, off = false): string {
  const root = mkdtemp(t, 'ci-boot-');
  const put = (name: string, text: string): void => {
    const file = path.join(root, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  };
  const boot = { module: 'apps/api/src/command.ts', env: { PORT: '3000' } };
  put('hfs.json', JSON.stringify({ hfs: 3, kind: 'app', project: 'demo', sides: { be: { apps: [{ name: 'api', kind: 'api', boot }] } } }));
  put('be/apps/api/src/app.module.ts', '');
  put('be/apps/api/src/command.ts', '');
  if (off) put('.starcistacks/application-stacks.yaml', 'schema: starci/application-stacks\ngates:\n  wiring: { run: off, reason: "only commands" }\n');
  return gitAdd(root);
}

async function run(cwd: string, wiringOk: boolean, entry: 'green' | 'red' | 'warning', args: string[] = []) {
  const calls: CommandStep[] = [];
  const orchestrate = orchestrateWith(async (step) => {
    calls.push(step);
    const proof = step.args.some((arg) => arg.includes('apps/api/src/command.ts'))
      ? { ok: entry === 'green', wiring: entry === 'red', message: 'fixture failure' } : { ok: wiringOk };
    return outcomeStep(step.id, { status: 0, signal: null, stdout: JSON.stringify({ ...proof, loaded: [] }), stderr: '' });
  });
  let output = '';
  const print = (s: string): void => { output += s; };
  const status = await main(['ci', 'boot', ...args], { cwd, orchestrate, stdout: print, stderr: print, env: { GITHUB_REF: 'refs/heads/dev', UNRELATED: 'do-not-inherit' } });
  return { status, output, calls };
}

test('ci boot reports regular wiring failures and still checks the declared root through the governor', async (t) => {
  const { status, output, calls } = await run(app(t), false, 'green');
  assert.equal(status, 1);
  assert.match(output, /BE_APP_BOOT_PROOF_MISSING/u);
  assert.match(output, /boot entry api: green/u);
  assert.equal(calls.length, 2);
  for (const step of calls) {
    assert.equal(step.command, 'npm exec');
    assert.equal(step.baseEnv?.['UNRELATED'], undefined);
  }
  assert.deepEqual(calls.map((step) => step.baseEnv?.['PORT']), [undefined, '3000']);
});

test('turning wiring off does not suppress the command boot or reuse its verdict', async (t) => {
  const cwd = app(t, true);
  const green = await run(cwd, false, 'green');
  assert.equal(green.status, 0);
  assert.equal(green.calls.length, 1);
  assert.match(green.output, /wiring: off/u);
  const red = await run(cwd, false, 'red');
  assert.equal(red.status, 1);
  assert.match(red.output, /BE_BOOT_ENTRY_FAILED/u);
  const warning = await run(cwd, false, 'warning');
  assert.equal(warning.status, 0);
  assert.match(warning.output, /BE_BOOT_ENTRY_UNJUDGED/u);
  assert.equal(fs.existsSync(path.join(cwd, '.starcistacks/cache')), false);
});

test('ci boot refuses options and operands before running a child and never echoes them', async (t) => {
  const cwd = app(t);
  for (const extra of ['--execute', 'unexpected-value']) {
    const result = await run(cwd, true, 'green', [extra]);
    assert.equal(result.status, 2);
    assert.equal(result.calls.length, 0);
    assert.equal(result.output.includes(extra), false);
  }
});
