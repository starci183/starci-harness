// The managed workflows must pass the harness's own rules: a template that fails an hfs rule is red in every app that takes it
// (6.17.69: the retry helper of images.yml held `while true` with a sleep, HFS_DEPLOY_SCHEDULER). Every managed workflow of representative apps (the runner's
// builder with the gha cache, the remote builder with a registry cache, a mirrored registry, the app's own runner, charts and job images) is rendered into an
// app and the whole rule set runs over it; any finding on a workflow fails. The scaffolded Dockerfiles of the same app ride along: their COPY sets are what the
// images workflow keys (`in-<key>`), so `image-input-missing` (HFS_IMAGE_INPUT_MISSING) and the docker rules judge them in the same run, and any finding on one fails too.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { checkRepo } from '../runtime/scripts/hfs/check.mjs';
import { deployScanFindings } from '../runtime/scripts/hfs/rules/deploy-scan.mjs';
import { isDockerfile } from '../runtime/scripts/hfs/rules/image-inputs.mjs';
import { loadSlotManifest, resolveRepoDeclaration } from '../runtime/scripts/hfs/slots.mjs';
import { imageFiles, renderTargets, type ResolvedApp } from '../managed/index.mjs';
import type { DeclaredStack } from '../managed/stack-images.mjs';
import { APP, PRESETS, cleanup, gitAdd, writeCleanRepo } from './helpers/hfs-cli-fixture.mjs';
import { specPins } from './helpers/spec-pins.mjs';

// reason: the stub carries only the facts the workflow templates read.
type AppSource = NonNullable<NonNullable<Parameters<typeof renderTargets>[2]>['source']>;

const environment = (name: string, kind: 'swarm' | 'k3s' = 'swarm') => ({ name, kind, auto: true, approval: 'none' as const, platforms: ['linux/amd64'] });
const BASE: DeclaredStack = {
  images: [{ service: 'api', app: 'core', buildArgs: false, sealed: false }, { service: 'web', app: 'web', buildArgs: true, sealed: true }],
  passEnv: [],
  imageEnvironments: { 'prod/app': ['core', 'web'] },
  environments: [environment('prod/app')],
  imageCache: 'gha',
};
const VARIANTS: Record<string, DeclaredStack> = {
  'runner builder, gha cache': BASE,
  'remote builder, registry cache': { ...BASE, imageBuilder: 'remote', imageMaxParallel: 2 },
  'buildkit-host on the own runner': { ...BASE, imageBuilder: 'buildkit-host', runner: { use: 'self-hosted', labels: ['self-hosted', 'linux', 'x64', 'nivo-build'] } as never },
  'registry cache': { ...BASE, imageCache: 'registry' },
  'k3s environment': { ...BASE, environments: [environment('prod/app', 'k3s')], k3sCi: true },
  // A k3s unit only its actors deploy by hand: ci.yml still preflights it on a release tag and the images job waits for that preflight.
  'k3s environment deployed by its actors': { ...BASE, environments: [{ ...environment('prod/app', 'k3s'), auto: false, actors: ['starci183'] }], k3sCi: true },
};

for (const [name, stack] of Object.entries(VARIANTS)) {
  test(`the managed workflows of an app (${name}) pass every hfs rule`, (t) => {
    const dir = writeCleanRepo(APP);
    t.after(() => cleanup([dir]));
    const source = { files: [], read: () => '', stack, hasImage: () => true } as unknown as AppSource;
    const workflows = renderTargets({ ...structuredClone(APP) }, PRESETS, { source }).filter((target) => target.path.startsWith('.github/workflows/'));
    assert.ok(workflows.some((target) => target.path.endsWith('images.yml')), 'images.yml is rendered');
    for (const target of workflows) {
      fs.mkdirSync(path.dirname(path.join(dir, target.path)), { recursive: true });
      fs.writeFileSync(path.join(dir, target.path), target.content);
    }
    // Every app's scaffolded image, the Next one included (the scaffold writes it once an app opts in), each as `starci app scaffold` writes it.
    // reason: resolveRepoDeclaration returns the RepoView of a declaration that validateHfs would resolve to this ResolvedApp.
    for (const image of imageFiles(resolveRepoDeclaration(loadSlotManifest(), structuredClone(APP)) as ResolvedApp, { hasImage: () => true })) {
      fs.mkdirSync(path.dirname(path.join(dir, image.path)), { recursive: true });
      fs.writeFileSync(path.join(dir, image.path), image.content);
    }
    gitAdd(dir);
    const dockerfiles = (fs.readdirSync(dir, { recursive: true }) as string[]).map((file) => file.split(path.sep).join('/')).filter((file) => isDockerfile(file) && !file.startsWith('node_modules/')).sort();
    assert.deepEqual(dockerfiles, ['be/apps/core/Dockerfile', 'fe/apps/web/Dockerfile'], 'the scaffolded Dockerfiles are rendered');
    // The whole tracked tree: the image rules read what a Dockerfile's build needs from the rest of the app.
    const files = execFileSync('git', ['-C', dir, 'ls-files'], { encoding: 'utf8' }).split('\n').filter(Boolean);
    assert.deepEqual(deployScanFindings({ repoRoot: dir, files, repo: { kind: 'app' } } as never).map((finding) => `${finding.code} ${finding.path}`), [], 'the deployment scan');
    // CI_DECLARATION_DRIFT compares the workflows with the fixture app's own declaration, which is not the stack stubbed here: an artifact of the fixture, no rule of the templates.
    const found = checkRepo({ repoRoot: dir, pins: specPins(), files, tree: false }).findings.filter((finding) => finding.code !== 'CI_DECLARATION_DRIFT' && finding.path !== undefined && (finding.path.startsWith('.github/workflows/') || dockerfiles.includes(finding.path)));
    assert.deepEqual(found.map((finding) => `${finding.code} ${finding.path}`), []);
  });
}
