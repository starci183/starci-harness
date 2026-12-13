// The workflows `starci app sync` generates must pass the harness's own rules: a template that fails an hfs rule is red in every app after a sync
// (6.17.69: the retry helper of images.yml held `while true` with a sleep, HFS_DEPLOY_SCHEDULER). Every managed workflow of representative apps (the runner's
// builder with the gha cache, the remote builder with a registry cache, a mirrored registry, the app's own runner, charts and job images) is rendered into an
// app and the whole rule set runs over it; any finding on a workflow fails.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { checkRepo } from '../runtime/scripts/hfs/check.mjs';
import { deployScanFindings } from '../runtime/scripts/hfs/rules/deploy-scan.mjs';
import { renderTargets } from '../sync/index.mjs';
import type { DeclaredStack } from '../sync/stack-images.mjs';
import { APP, PRESETS, cleanup, gitAdd, writeCleanRepo } from './helpers/hfs-cli-fixture.mjs';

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
    gitAdd(dir);
    const files = workflows.map((target) => target.path);
    assert.deepEqual(deployScanFindings({ repoRoot: dir, files, repo: { kind: 'app' } } as never).map((finding) => `${finding.code} ${finding.path}`), [], 'the deployment scan');
    // CI_DECLARATION_DRIFT compares the workflows with the fixture app's own declaration, which is not the stack stubbed here: an artifact of the fixture, no rule of the templates.
    const found = checkRepo({ repoRoot: dir, files, tree: false }).findings.filter((finding) => finding.code !== 'CI_DECLARATION_DRIFT' && finding.path !== undefined && finding.path.startsWith('.github/workflows/'));
    assert.deepEqual(found.map((finding) => `${finding.code} ${finding.path}`), []);
  });
}
