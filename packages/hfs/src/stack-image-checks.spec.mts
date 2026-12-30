// proves: STACKS_IMAGE_CHECK_INVALID
// `images.checks` of .starcistacks/application-stacks.yaml: a bash script images.yml runs on the image it built, before the push. A red one leaves the image unpushed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeImageChecks } from '../runtime/scripts/hfs/stack-images-registry.mjs';
import { declaredStack, stackWorkflowVariables } from '../managed/stack-images.mjs';
import { imageApps } from '../managed/index.mjs';
import { loadSlotManifest, resolveRepoDeclaration } from '../runtime/scripts/hfs/slots.mjs';

const DECLARATION = { images: { checks: { api: 'ci/image.proof.sh' } }, environments: { 'prod/app': { deploy: { images: { api: { app: 'api' }, worker: { app: 'worker' } } } } } };
const manifest = loadSlotManifest();
// reason: hfs.json declarations are JSON trees the assertions build and judge.
type Json = any;
const app: Json = resolveRepoDeclaration(manifest, { hfs: manifest.major, kind: 'app', project: 'demo', sides: { be: { apps: [{ name: 'api', kind: 'api', contract: 'rest' }, { name: 'worker', kind: 'worker' }], kinds: ['api', 'jobs'] } } });
const workflowOf = (declaration: Json): string => {
  const stack = declaredStack(declaration);
  return stackWorkflowVariables(stack, 'demo', imageApps(app, undefined, stack.jobImages), '22').imageJobs ?? '';
};
const step = (workflow: string, name: string): string => workflow.split(`- name: ${name}\n`)[1]!.split(/\n +- (?:name|uses): /u)[0]!;

test('`stacks-deploy-config-invalid` images.checks: a script that exists for a declared image passes; a missing script, an unknown image, a path that leaves the repository and a non-map are refused', () => {
  const asked = { hasScript: (path: string) => path === 'ci/image.proof.sh', images: new Set(['api']) };
  assert.deepEqual(normalizeImageChecks({ api: 'ci/image.proof.sh' }, asked), { checks: { api: 'ci/image.proof.sh' }, problems: [] });
  assert.deepEqual(normalizeImageChecks(undefined), { checks: {}, problems: [] });
  const messages = (block: unknown) => normalizeImageChecks(block, asked).problems;
  assert.match(messages({ api: 'ci/gone.sh' })[0]!.message, /ci\/gone\.sh does not exist/);
  assert.match(messages({ web: 'ci/image.proof.sh' })[0]!.message, /is no image of the app/);
  for (const script of ['../x.sh', 'ci/../x.sh', '/x.sh', 'ci/x y.sh', 'ci/x.mjs', 'ci/x.sh;true', 7]) assert.match(messages({ api: script })[0]!.message, /path of a \.sh script/, String(script));
  assert.match(messages(['api'])[0]!.message, /must map an image name/);
  assert.ok(messages({ web: 'x.sh' }).every((problem) => problem.code === 'STACKS_IMAGE_CHECK_INVALID'));
});

test('images.yml runs the check on the loaded image before the build that pushes, and on a reused digest before it is tagged', () => {
  const workflow = workflowOf(DECLARATION);
  assert.match(workflow, /- name: api\n(?:\s+\w+: .*\n){3}\s+check: 'api=ci\/image\.proof\.sh'/);
  assert.match(workflow, /- name: worker\n(?:\s+\w+: .*\n){3}\s+check: ''/);
  const check = step(workflow, 'check the built image');
  assert.match(check, /--load --provenance=false/);
  assert.doesNotMatch(check, /--push/);
  assert.match(check, /IMAGE_NAME="\$\{check%%=\*\}" bash "\$\{check#\*=\}" "\$ref"/);
  assert.ok(workflow.indexOf('- name: check the built image') < workflow.indexOf('- name: build and push the image'));
  const reuse = step(workflow, 'reuse the build of this source');
  assert.ok(reuse.indexOf('bash "${check#*=}"') > 0 && reuse.indexOf('bash "${check#*=}"') < reuse.indexOf('imagetools create'));
});

test('an app that names no check renders the workflow it always did', () => {
  const workflow = workflowOf({ environments: DECLARATION.environments });
  assert.doesNotMatch(workflow, /check:|CHECKS|starci-check/);
});
