// proves: CI_SECRET_SEALED
// proves: CI_SECRET_SEALED
// proves: APP_SECRET_IN_CI
// proves: APP_SECRET_IN_CI
// proves: CI_DECLARATION_DRIFT
// proves: CI_DECLARATION_DRIFT
import test from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ciCustodyFindings } from './ci-custody.mjs';
import { mkdtemp } from '../../../../../test/helpers/tmpdir.mjs';

const SEALED_FAILURE = 'CI_SECRET_SEALED';
const RUNTIME_FAILURE = 'APP_SECRET_IN_CI';
const DRIFT_FAILURE = 'CI_DECLARATION_DRIFT';
const workflow = (reads: string) => `name: ci\non: push\njobs:\n  build:\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo\n        env:\n          A: \${{ ${reads} }}\n`;
const sealedMember = (keys: string[]) => keys.map((key) => `${key}: ENC[AES256_GCM,data:abc,type:str]`).join('\n') + '\nsops:\n  version: 3.9.0\n';
const GRANT = { service: 'api', from: [{ member: 'api', keys: ['DB_PASSWORD'] }] };
const declaration = (ci: object, extra: object = {}) => ({ ci, stacks: { app: { summary: 'the app' } }, environments: { 'prod/app': { deploy: { secrets: { grants: [GRANT] } } } }, ...extra });
// The declaration is written as flow-style YAML (JSON is a YAML subset), so no hand indentation is needed.
const tree = (t: TestContext, { doc, workflows = {}, sealed = { 'prod/app/secrets/api.enc.yaml': ['DB_PASSWORD'] } }: { doc: object; workflows?: Record<string, string>; sealed?: Record<string, string[]> }) => {
  const root = mkdtemp(t, 'hfs-ci-custody-');
  const put = (file: string, content: string) => { fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); fs.writeFileSync(path.join(root, file), content); };
  put('.starcistacks/application-stacks.yaml', JSON.stringify(doc, null, 2) + '\n');
  for (const [file, keys] of Object.entries(sealed)) put(`.starcistacks/${file}`, sealedMember(keys));
  for (const [name, text] of Object.entries(workflows)) put(`.github/workflows/${name}`, text);
  return root;
};
const run = (root: string) => ciCustodyFindings({ repoRoot: root, repo: { kind: 'app' }, isRoot: true });
const codes = (findings: { code: string }[]) => findings.map((finding) => finding.code);
const cleanCi = { secrets: [{ name: 'DEPLOY_TOKEN', scope: 'repository' }], vars: [] };

test(`a conforming tree with a separate CI secret and sealed app key is clean of custody findings`, (t) => {
  const root = tree(t, { doc: declaration(cleanCi), workflows: { 'ci.yml': workflow('secrets.DEPLOY_TOKEN') } });
  assert.deepEqual(run(root), []);
});

test(`${SEALED_FAILURE} violation - a CI secret that is also a sealed member key is refused`, (t) => {
  const doc = declaration({ secrets: [{ name: 'DB_PASSWORD', scope: 'repository' }], vars: [] });
  const found = run(tree(t, { doc, workflows: { 'ci.yml': workflow('secrets.DB_PASSWORD') } }));
  assert.ok(codes(found).includes(SEALED_FAILURE));
  assert.ok(found.find((finding) => finding.code === SEALED_FAILURE).path.endsWith('prod/app/secrets/api.enc.yaml'));
});

test(`${SEALED_FAILURE} valid - a CI secret whose name is not a sealed key passes`, (t) => {
  const doc = declaration({ secrets: [{ name: 'DEPLOY_TOKEN', scope: 'repository' }], vars: [] });
  const found = run(tree(t, { doc, workflows: { 'ci.yml': workflow('secrets.DEPLOY_TOKEN') } }));
  assert.ok(!codes(found).includes(SEALED_FAILURE));
});

test(`${RUNTIME_FAILURE} violation - a granted sealed key declared as a CI var is rejected`, (t) => {
  const doc = declaration({ secrets: [], vars: [{ name: 'DB_PASSWORD', scope: 'repository', value: 'x', optional: true }] });
  assert.ok(codes(run(tree(t, { doc }))).includes(RUNTIME_FAILURE));
});

test(`${RUNTIME_FAILURE} passing - a sealed key the grant does not select may share a CI name`, (t) => {
  const doc = declaration({ secrets: [], vars: [{ name: 'OTHER_KEY', scope: 'repository', value: 'x', optional: true }] });
  const found = run(tree(t, { doc, sealed: { 'prod/app/secrets/api.enc.yaml': ['DB_PASSWORD', 'OTHER_KEY'] } }));
  assert.ok(!codes(found).includes(RUNTIME_FAILURE));
});

test(`${DRIFT_FAILURE} violation - an undeclared workflow read is refused`, (t) => {
  const text = workflow('secrets.DEPLOY_TOKEN') + '      - run: echo ${{ secrets.UNDECLARED_KEY }}\n';
  const found = run(tree(t, { doc: declaration(cleanCi), workflows: { 'ci.yml': text } }));
  assert.ok(found.some((finding) => finding.code === DRIFT_FAILURE && finding.message.includes('UNDECLARED_KEY')));
});

test(`${DRIFT_FAILURE} negative - a non-optional declaration no workflow reads is rejected`, (t) => {
  const found = run(tree(t, { doc: declaration(cleanCi), workflows: { 'ci.yml': workflow('github.sha') } }));
  assert.ok(found.some((finding) => finding.code === DRIFT_FAILURE && finding.message.includes('DEPLOY_TOKEN')));
});

test(`${DRIFT_FAILURE} fail - a service token binding naming an undeclared secret is flagged`, (t) => {
  const doc = declaration(cleanCi, { services: { sonar: { ci: { token: 'SONAR_TOKEN' } } } });
  const found = run(tree(t, { doc, workflows: { 'ci.yml': workflow('secrets.DEPLOY_TOKEN') } }));
  assert.ok(found.some((finding) => finding.code === DRIFT_FAILURE && finding.message.includes('SONAR_TOKEN')));
});

test(`${DRIFT_FAILURE} valid - automatic GITHUB_TOKEN and optional declarations stay quiet`, (t) => {
  const doc = declaration({ secrets: [{ name: 'DEPLOY_TOKEN', scope: 'repository', optional: true }], vars: [] });
  assert.deepEqual(run(tree(t, { doc, workflows: { 'ci.yml': workflow('secrets.GITHUB_TOKEN') } })), []);
});

test(`${DRIFT_FAILURE} valid - STARCI_DEPLOY_PAUSED, the brake the managed deploy reads, needs no declaration, and every other variable still does`, (t) => {
  const doc = declaration({ secrets: [], vars: [] });
  assert.deepEqual(run(tree(t, { doc, workflows: { 'stack-deploy.yml': workflow('vars.STARCI_DEPLOY_PAUSED') } })), []);
  const found = run(tree(t, { doc, workflows: { 'stack-deploy.yml': workflow('vars.OTHER_FLAG') } }));
  assert.ok(found.some((finding) => finding.code === DRIFT_FAILURE && finding.message.includes('OTHER_FLAG')));
});
