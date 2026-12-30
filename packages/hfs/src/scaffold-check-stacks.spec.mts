// proves: STACKS_LOCAL_CONFIG_INVALID, HFS_PACKAGE_BYPASS
// A fresh starter passes its own check on what it declares: the dev environment carries the local block `starci app stack up`
// runs and a runbook that names that verb (`stacks-local-config-invalid`), and every Dockerfile copies only folders the app holds (`docker-build-context`: a back end that emits no
// contract has no be/contracts/, so no Next image copies it). The starter leaves out what a generator writes on first use, so the packages of `starciwork-forbidden`
// are judged on the app after `add cli` and `add job` too.
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { bundledPresets } from '../managed/index.mjs';
import { scaffoldApp } from '../scaffold/app.mjs';
import type { LockResult } from '../scaffold/app.mjs';
import { addKind } from '../scaffold/add.mjs';
import { init } from '../runtime/scripts/api/git/init.mjs';
import { checkRepo } from '../runtime/scripts/hfs/check.mjs';
import { specPins } from './helpers/spec-pins.mjs';

const HARNESS = { version: '1.1.0-alpha.3' };
// HFS_DOC_ too: a runbook the starter writes cites only what the app holds (`doc-path-missing`: a harness path like contexts/machine/monitoring/owner.yaml is missing in the app).
const JUDGED = /^(?:STACKS_|HFS_DOCKER_|HFS_DOC_)/u;

const lockedOk = (root: string): LockResult => {
  fs.writeFileSync(path.join(root, 'package-lock.json'), '{}\n');
  return { ok: true };
};

/** Scaffolds a starter into a temporary folder and answers the stack and image findings its own check raises. */
function starterFindings(t: TestContext): { root: string; codes: string[] } {
  const into = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-scaffold-check-'));
  t.after(() => fs.rmSync(into, { recursive: true, force: true }));
  const { root, files } = scaffoldApp({ name: 'demo', harness: HARNESS, pins: specPins(HARNESS), into, presets: bundledPresets(), lock: lockedOk, initGit: init });
  const codes = checkRepo({ repoRoot: root, harness: HARNESS, pins: specPins(HARNESS), files }).findings.map((finding) => finding.code).filter((code) => JUDGED.test(code));
  return { root, codes };
}

test(`a fresh starter raises no stack or image finding of its own check`, (t) => {
  const { root, codes } = starterFindings(t);
  assert.deepEqual(codes, []);
  assert.match(fs.readFileSync(path.join(root, '.starcistacks', 'dev', 'app', 'README.md'), 'utf8'), /starci app stack up --env dev\/app --execute/u);
});

test("the starter's Next images copy no be/contracts while its back end emits no contract", (t) => {
  const { root } = starterFindings(t);
  assert.equal(fs.existsSync(path.join(root, 'be', 'contracts')), false);
  assert.deepEqual(fs.readdirSync(path.join(root, 'fe', 'apps')), ['web']);
  for (const app of fs.readdirSync(path.join(root, 'fe', 'apps'))) {
    const dockerfile = path.join(root, 'fe', 'apps', app, 'Dockerfile');
    if (fs.existsSync(dockerfile)) assert.doesNotMatch(fs.readFileSync(dockerfile, 'utf8'), /COPY be\/contracts/u, app);
  }
});

test('an app given its command line and a job by the add verbs uses every package through its owner', (t) => {
  const { root } = starterFindings(t);
  // A job needs the worker service the owner declares first.
  const stack = path.join(root, '.starcistacks', 'prod', 'app', 'infra', 'swarm', 'stack.yaml');
  fs.writeFileSync(stack, fs.readFileSync(stack, 'utf8').replace(/\r?\nnetworks:\r?\n/u, `\n  worker:\n    image: "demo/worker:v0.0.0@sha256:${'0'.repeat(64)}"\n    networks: [app]\nnetworks:\n`));
  addKind({ repoRoot: root, pins: specPins(HARNESS), noun: 'cli', name: 'migrate' });
  addKind({ repoRoot: root, pins: specPins(HARNESS), noun: 'job', name: 'digest', options: { noTypes: true } });
  const files = fs.readdirSync(root, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile())
    .map((entry) => path.relative(root, path.join(entry.parentPath, entry.name)).replaceAll('\\', '/')).filter((file) => !file.startsWith('.git/'));
  assert.ok(files.includes('be/src/modules/platform/database/migration-runner.service.ts'));
  const packages = checkRepo({ repoRoot: root, harness: HARNESS, pins: specPins(HARNESS), files }).findings
    .filter((finding) => finding.level === 'error' && finding.code.startsWith('HFS_PACKAGE_'))
    .map(({ code, path: file, message }) => `${code} ${file}: ${message}`);
  assert.deepEqual(packages, []);
});
