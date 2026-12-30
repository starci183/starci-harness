// proves: STACKS_IMAGE_JOB_INVALID
// A job-only stack image (`images.jobs` of .starcistacks/application-stacks.yaml): its Dockerfile lives in .starcistacks/images/<name>/, images.yml builds and
// publishes it to the declared registry like any other image, and no Swarm service has to run it (a Helm Job does, the migrate image of a chart).
import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeImageJobs } from '../runtime/scripts/hfs/stack-images-registry.mjs';
import { stackSideFindings } from '../runtime/scripts/hfs/rules/project-sides.mjs';
import { declaredStack, stackWorkflowVariables } from '../managed/stack-images.mjs';
import { imageApps } from '../managed/index.mjs';
import { loadSlotManifest, resolveRepoDeclaration } from '../runtime/scripts/hfs/slots.mjs';

const MIGRATE = '.starcistacks/images/migrate/Dockerfile';
const DECLARATION = { images: { jobs: ['migrate'] }, stacks: { app: { summary: 'the app' } }, environments: { 'prod/app': { deploy: { images: { api: { app: 'api' } } } } } };
const manifest = loadSlotManifest();
// reason: hfs.json declarations are JSON trees the assertions build and judge.
type Json = any;
const declare = (sides: Json) => resolveRepoDeclaration(manifest, { hfs: manifest.major, kind: 'app', project: 'demo', sides });
const app: Json = declare({ be: { apps: [{ name: 'api', kind: 'api', contract: 'rest' }], kinds: ['api'] } });

test('images.jobs is read as a sorted, valid list; db, storage and a malformed name are not jobs', () => {
  assert.deepEqual(declaredStack({ images: { jobs: ['migrate', 'backup', 'db', 'storage', 'Bad Name', 7, 'migrate'] } }).jobImages, ['backup', 'migrate']);
  assert.deepEqual(declaredStack({}).jobImages, []);
});

test('`stacks-deploy-config-invalid` images.jobs: a name with its Dockerfile passes; a missing Dockerfile, a managed image, an app of a side, a duplicate and a non-list are refused', () => {
  const has = (name: string) => name === 'migrate';
  assert.deepEqual(normalizeImageJobs(['migrate'], { hasDockerfile: has, sideApps: new Set(['api']) }), { jobs: ['migrate'], problems: [] });
  assert.deepEqual(normalizeImageJobs(undefined), { jobs: [], problems: [] });
  const messages = (block: unknown) => normalizeImageJobs(block, { hasDockerfile: has, sideApps: new Set(['api']) }).problems;
  assert.match(messages(['seed'])[0]!.message, /\.starcistacks\/images\/seed\/Dockerfile does not exist/);
  assert.match(messages(['db'])[0]!.message, /reserved for the direct upstream backing image/);
  assert.match(messages(['api'])[0]!.message, /app of a declared side/);
  assert.match(messages(['migrate', 'migrate'])[0]!.message, /listed twice/);
  assert.match(messages('migrate')[0]!.message, /list of image names/);
  assert.ok(messages(['Bad']).every((problem) => problem.code === 'STACKS_IMAGE_JOB_INVALID'));
});

test('images.yml builds and publishes a job image and no deploy block names it', () => {
  const stack = declaredStack(DECLARATION);
  const apps = imageApps(app, undefined, stack.jobImages);
  assert.deepEqual(apps.find((entry) => entry.name === 'migrate'), { name: 'migrate', file: MIGRATE, job: true });
  const workflow = stackWorkflowVariables(stack, 'demo', apps, '22').imageJobs ?? '';
  assert.match(workflow, /- name: migrate\n\s+file: \.starcistacks\/images\/migrate\/Dockerfile\n\s+deployed: false\n\s+args: false\n\s+job: true/);
  // `matrix.job == true`: an entry without job reads null, and `false || null` hands build-push-action an empty push (nivoos v0.0.23).
  assert.match(workflow, /PUSH: \$\{\{ inputs\.push && \(matrix\.deployed \|\| matrix\.job == true\) \}\}/);
  assert.match(workflow, /inputs\.release && inputs\.push && \(matrix\.deployed \|\| matrix\.job == true\)/);
  assert.doesNotMatch(workflow, /matrix\.job\)/, 'never a bare matrix.job');
  assert.doesNotMatch(workflow, /migrate \$\{\{/, 'it is no deployed service');
});

test('an app that declares no job image renders the workflow it always did', () => {
  const stack = declaredStack({ environments: DECLARATION.environments });
  const workflow = stackWorkflowVariables(stack, 'demo', imageApps(app, undefined, stack.jobImages), '22').imageJobs ?? '';
  assert.match(workflow, /PUSH: \$\{\{ inputs\.push && matrix\.deployed \}\}/);
  assert.doesNotMatch(workflow, /matrix\.job|job: true/);
});

test('`side-undeclared`: a job image named by a deploy block is a stack image, not a component of a missing side', () => {
  const doc = { sides: { be: true, fe: false, packages: false }, images: { jobs: ['migrate'] }, stacks: { app: { summary: 'the app' } }, environments: { 'prod/app': { deploy: { images: { migrate: { app: 'migrate' } } } } } };
  assert.deepEqual(stackSideFindings(app, doc).map((finding) => finding.code), []);
  const undeclared = { ...doc, images: {} };
  assert.deepEqual(stackSideFindings(app, undeclared).map((finding) => finding.code), ['STACKS_COMPONENT_SIDE']);
});
