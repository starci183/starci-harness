// The jobs package (`be-infra-owner` BE_INFRA_OWNER): @starci/jobs is owned by platform/jobs alone, the stack pins it at its own package version, and what the
// generator lays into an app is the package's own: each migration byte for byte, and no import of the broker behind it.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { parseYaml } from '../runtime/engine/yaml.mjs';
import { bundledPins } from '../runtime/scripts/hfs/canon-pins.mjs';
import { loadSlotManifest } from '../runtime/scripts/hfs/slots.mjs';
import { CORE_MOLDS } from '../runtime/scripts/hfs/architecture/mold-core-checks.mjs';
import { judgeCase } from './helpers/mold-cases.mjs';

const REPOSITORY = path.resolve(import.meta.dirname, '..', '..', '..');
const PACKAGE = path.join(REPOSITORY, 'packages', 'jobs');
const PATTERNS = path.join(import.meta.dirname, '..', 'templates', 'be', 'patterns');
const text = (...file: string[]): string => fs.readFileSync(path.join(...file), 'utf8').replaceAll('\r\n', '\n');

const templates = (folder: string): string[] => fs.readdirSync(path.join(PATTERNS, folder), { recursive: true }).map(String)
  .filter((file) => file.endsWith('.ts.tpl')).map((file) => path.join(PATTERNS, folder, file));

test('the manifest gives @starci/jobs to platform/jobs alone', () => {
  assert.deepEqual(loadSlotManifest().ruleParams.be.infraOwners['@starci/jobs'], ['platform/jobs']);
});

test('the test entry of @starci/jobs is the test world\'s alone, not even the glue\'s', () => {
  assert.deepEqual(loadSlotManifest().ruleParams.be.infraOwners['@starci/jobs/testing'], ['slot:be.tests.world', 'slot:be.tests.world.kit']);
});

test('the test world imports the test entry, and the glue and the app code do not', () => {
  const rule = CORE_MOLDS.find((mold) => mold.id === 'infra-import-owner')!;
  const code = 'import { loseBroker } from "@starci/jobs/testing"; export { loseBroker };';
  const found = (file: string): number => judgeCase(rule, { file, code, findings: [] }).length;
  assert.equal(found('src/tests/world/kit/lost-broker.ts'), 0);
  assert.equal(found('src/modules/platform/jobs/jobs.glue.ts'), 1);
  assert.equal(found('src/modules/domain/order/order.service.ts'), 1);
});

test('the stack and the scaffold pin @starci/jobs, bullmq and ioredis at what the package declares', () => {
  const declared = JSON.parse(text(PACKAGE, 'package.json')); // reason: parsed package.json
  const stack = parseYaml(text(REPOSITORY, 'contexts', 'package', 'stack', 'pins.yaml')).pins;
  assert.equal(stack['@starci/jobs'].version, declared.version);
  assert.equal(bundledPins()['@starci/jobs']!.version, declared.version);
  for (const client of ['bullmq', 'ioredis']) assert.equal(stack[client].version, declared.dependencies[client], client);
});

test('the migrations an app gets are those of the package', () => {
  const copies = { '0001_jobs.sql': 'jobs.sql.tpl', '0002_retry.sql': 'jobs-retry.sql.tpl', '0003_not_now.sql': 'jobs-not-now.sql.tpl', '0004_nobody.sql': 'jobs-nobody.sql.tpl', '0005_receipt.sql': 'jobs-receipt.sql.tpl' };
  for (const [file, copy] of Object.entries(copies)) assert.equal(text(PATTERNS, 'jobs', 'platform', copy), text(PACKAGE, 'migrations', file));
  assert.deepEqual(fs.readdirSync(path.join(PACKAGE, 'migrations')).sort(), Object.keys(copies), 'a further migration needs its copy beside these, and the generator has to lay all of them');
});

test('no template of a queue or a job imports the broker, and only the glue imports the package', () => {
  for (const file of [...templates('jobs'), ...templates('queues')]) {
    const relative = path.relative(PATTERNS, file).replaceAll('\\', '/');
    assert.doesNotMatch(text(file), /from "(?:bullmq|ioredis)"/, relative);
    if (!relative.startsWith('jobs/platform/')) assert.doesNotMatch(text(file), /from "@starci\/jobs"/, relative);
  }
});
