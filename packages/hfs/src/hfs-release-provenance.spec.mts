// proves: HFS_RELEASE_TAG_MISMATCH
// proves: HFS_RELEASE_TAG_MISMATCH
// proves: HFS_DB_DEPLOY_UNGUARDED
// proves: HFS_DB_DEPLOY_UNGUARDED
import test from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { stringifyYaml as stringify } from '../runtime/engine/yaml.mjs';
import { withoutGitLocalEnv } from '../runtime/scripts/lib/git.mjs';
import { releaseProvenanceFindings } from '../runtime/scripts/hfs/rules/release-provenance.mjs';

import { OR_EXIT_ZERO, OR_TRUE } from './fixtures/loosening/swallows.mjs';

const IMAGE = '.github/workflows/images.yml';
const DB = '.github/workflows/db-deploy.yml';
const VERSION = '1.2.3';
const TAG_GUARD = "startsWith(github.ref, 'refs/tags/v')";
const CHECKOUT = { uses: 'actions/checkout@0123456789012345678901234567890123456789' };
const MIGRATE = { run: 'npm run db:push' };
const TRIGGER = { push: { tags: ['v*'] }, workflow_dispatch: {} };

function tree(t: TestContext, content: Record<string, string> = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-release-provenance-'));
  const entries = { 'package.json': JSON.stringify({ name: 'demo', version: VERSION }), ...content };
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const [file, text] of Object.entries(entries)) {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), text);
  }
  return { repoRoot: dir, files: Object.keys(entries) };
}

function git(root: string, ...args: string[]) {
  return execFileSync('git', args, { cwd: root, env: withoutGitLocalEnv(process.env), encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
}

function tagged(t: TestContext, tag: string, content?: Record<string, string>) {
  const fixture = tree(t, content);
  git(fixture.repoRoot, 'init', '--quiet');
  git(fixture.repoRoot, 'add', '.');
  git(fixture.repoRoot, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '--quiet', '--no-gpg-sign', '-m', 'fixture');
  git(fixture.repoRoot, 'tag', tag);
  return fixture;
}

// The fixture is the only release under test: the CI run that executes this spec may itself be a tag build.
const LOCAL_ENV = Object.fromEntries(Object.entries(process.env).filter(([key]) => key !== 'GITHUB_ACTIONS' && key !== 'GITHUB_REF'));

function check(fixture: { repoRoot: string; files: string[] }, extra: Record<string, unknown> = {}) {
  return releaseProvenanceFindings({ ...fixture, repo: { kind: 'app', profile: 'app' }, isRoot: true, env: LOCAL_ENV, ...extra });
}

const dbWorkflow = (job: Record<string, unknown> = {}, on: object = TRIGGER) => stringify({ name: 'database deploy', on, jobs: { deploy: { 'runs-on': 'ubuntu-latest', steps: [CHECKOUT, MIGRATE], ...job } } });
const imageWorkflow = (tags = 'ghcr.io/demo/api:${{ github.ref_name }}', job: Record<string, unknown> = {}, on: object = TRIGGER) => stringify({
  name: 'images', on, jobs: { image: { 'runs-on': 'ubuntu-latest', if: TAG_GUARD, steps: [CHECKOUT, { uses: 'docker/build-push-action@0123456789012345678901234567890123456789', with: { context: '.', tags, push: true } }], ...job } },
});
const codes = (findings: { code: string }[]) => findings.map((finding) => finding.code);

test(`HFS_RELEASE_TAG_MISMATCH@tagged package and image refs agree, including prerelease/build semver`, (t) => {
  const version = '2.0.0-alpha.15+build.7';
  const fixture = tagged(t, `v${version}`, {
    'package.json': JSON.stringify({ version }), [IMAGE]: imageWorkflow(), [DB]: dbWorkflow({ if: TAG_GUARD }),
  });
  assert.deepEqual(check(fixture), []);
});

test(`HFS_RELEASE_TAG_MISMATCH@injected GitHub Actions refs are checked and deduplicated`, (t) => {
  const fixture = tagged(t, `v${VERSION}`);
  const env = { ...process.env, GITHUB_ACTIONS: 'true', GITHUB_REF: 'refs/tags/v9.9.9' };
  assert.deepEqual(check(fixture, { env }).map((finding) => finding.tag), ['v9.9.9']);
  env.GITHUB_REF = `refs/tags/v${VERSION}`;
  assert.deepEqual(check(fixture, { env }), []);
  env.GITHUB_ACTIONS = 'false';
  env.GITHUB_REF = 'refs/tags/v9.9.9';
  assert.deepEqual(check(fixture, { env }), []);
});

test(`HFS_RELEASE_TAG_MISMATCH@every release tag at HEAD must equal package version`, (t) => {
  const fixture = tagged(t, 'v1.2.2');
  git(fixture.repoRoot, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'tag', '-a', `v${VERSION}`, '-m', 'release');
  const findings = check(fixture);
  assert.deepEqual(codes(findings), ['HFS_RELEASE_TAG_MISMATCH']);
  assert.equal(findings[0]?.path, 'package.json');
  assert.equal(findings[0]?.tag, 'v1.2.2');
  assert.equal(findings[0]?.level, 'error');
  git(fixture.repoRoot, 'tag', 'vproduction');
  assert.equal(check(fixture).length, 2, 'a non-semver v-tag cannot be a release');
  git(fixture.repoRoot, 'tag', 'v1.2.3-01');
  assert.equal(check(fixture).length, 3, 'numeric prerelease identifiers cannot have leading zeros');
});

test(`HFS_RELEASE_TAG_MISMATCH@ordinary development and tags on other commits do not invent a release`, (t) => {
  const fixture = tagged(t, `v${VERSION}`);
  git(fixture.repoRoot, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '--quiet', '--allow-empty', '--no-gpg-sign', '-m', 'development');
  fs.writeFileSync(path.join(fixture.repoRoot, 'package.json'), JSON.stringify({ version: '1.3.0' }));
  assert.deepEqual(check(fixture), []);
  assert.deepEqual(check(tree(t)), [], 'an unpacked tree has no Git release ref');
});

test(`HFS_RELEASE_TAG_MISMATCH@mutable, stale, missing and transformed image tags fail`, (t) => {
  for (const tags of ['ghcr.io/demo/api:ci', 'ghcr.io/demo/api:latest', 'ghcr.io/demo/api:v1.2.2', undefined,
    'ghcr.io/demo/api:v${{ github.ref_name }}', 'ghcr.io/demo/api:${{ github.ref_name }}-ci',
    'ghcr.io/demo/api:${{ github.ref_name }}\nghcr.io/demo/api:latest']) {
    const fixture = tree(t, { [IMAGE]: imageWorkflow(tags === undefined ? '' : tags) });
    assert.deepEqual(codes(check(fixture)), ['HFS_RELEASE_TAG_MISMATCH'], `tags: ${String(tags)}`);
  }
  assert.deepEqual(check(tree(t, { [IMAGE]: imageWorkflow(`ghcr.io/demo/api:v${VERSION}`) })), []);
  assert.deepEqual(check(tree(t, { [IMAGE]: imageWorkflow('ghcr.io/demo/api:${{github.ref_name}}', { if: undefined }, { push: { tags: ['v*'] } }) })), []);
});

test(`HFS_RELEASE_TAG_MISMATCH@manual image dispatch and checkout overrides require provenance`, (t) => {
  const unguarded = tree(t, { [IMAGE]: imageWorkflow(undefined, { if: undefined }) });
  assert.deepEqual(codes(check(unguarded)), ['HFS_RELEASE_TAG_MISMATCH']);
  const override = tree(t, { [IMAGE]: imageWorkflow(undefined, { steps: [{ ...CHECKOUT, with: { ref: '${{ inputs.ref }}' } }, { uses: 'docker/build-push-action@0123456789012345678901234567890123456789', with: { tags: `ghcr.io/demo/api:v${VERSION}` } }] }) });
  assert.deepEqual(codes(check(override)), ['HFS_RELEASE_TAG_MISMATCH']);
});

test(`HFS_DB_DEPLOY_UNGUARDED@tag-only triggers and per-job release guards pass`, (t) => {
  for (const condition of [TAG_GUARD, `\${{ ${TAG_GUARD} }}`, `(${TAG_GUARD}) && success()`,
    `github.ref_type == 'tag' && startsWith(github.ref_name, 'v')`, `(${TAG_GUARD} && success()) || github.ref == 'refs/tags/v${VERSION}'`]) {
    assert.deepEqual(check(tree(t, { [DB]: dbWorkflow({ if: condition }) })), [], condition);
  }
  assert.deepEqual(check(tree(t, { [DB]: dbWorkflow({}, { push: { tags: ['v*'] } }) })), []);
});

test(`HFS_DB_DEPLOY_UNGUARDED@non-tag dispatch and widened or unrelated guards fail`, (t) => {
  for (const condition of [undefined, `${TAG_GUARD} ${OR_TRUE}`, `!${TAG_GUARD}`, "contains(github.ref, 'refs/tags/v')",
    "github.ref_type == 'tag'", "github.ref == 'refs/tags/vproduction'", "inputs.ref_type == 'tag'"]) {
    const findings = check(tree(t, { [DB]: dbWorkflow({ if: condition }) }));
    assert.deepEqual(codes(findings), ['HFS_DB_DEPLOY_UNGUARDED'], String(condition));
    assert.equal(findings[0]?.path, DB);
  }
  const commented = `# if: ${TAG_GUARD}\n${dbWorkflow()}`;
  assert.deepEqual(codes(check(tree(t, { [DB]: commented }))), ['HFS_DB_DEPLOY_UNGUARDED']);
  assert.deepEqual(codes(check(tree(t, { [DB]: dbWorkflow({}, { push: { tags: ['v*'], branches: ['main'] } }) }))), ['HFS_DB_DEPLOY_UNGUARDED']);
});

test(`HFS_DB_DEPLOY_UNGUARDED@an unconditional rejecting shell guard runs before migration`, (t) => {
  for (const run of ['[[ "$GITHUB_REF" == refs/tags/v* ]] || exit 1', 'set -euo pipefail\ncase "$GITHUB_REF" in\n  refs/tags/v*) ;;\n  *) exit 1 ;;\nesac']) {
    const steps = [CHECKOUT, { run: 'npm ci --ignore-scripts' }, { run }, MIGRATE];
    assert.deepEqual(check(tree(t, { [DB]: dbWorkflow({ steps }) })), [], run);
  }
  for (const guard of [{ run: `[[ "$GITHUB_REF" == refs/tags/v* ]] ${OR_EXIT_ZERO}` },
    { run: '[[ "$GITHUB_REF" == refs/tags/v* ]] || exit 1', if: 'false' },
    { run: '[[ "$GITHUB_REF" == refs/tags/v* ]] || exit 1', 'continue-on-error': true },
    { run: '# [[ "$GITHUB_REF" == refs/tags/v* ]] || exit 1\necho done' }]) {
    assert.deepEqual(codes(check(tree(t, { [DB]: dbWorkflow({ steps: [CHECKOUT, guard, MIGRATE] }) }))), ['HFS_DB_DEPLOY_UNGUARDED']);
  }
  assert.deepEqual(codes(check(tree(t, { [DB]: dbWorkflow({ steps: [MIGRATE, { run: '[[ "$GITHUB_REF" == refs/tags/v* ]] || exit 1' }] }) }))), ['HFS_DB_DEPLOY_UNGUARDED']);
  const guard = { run: '[[ "$GITHUB_REF" == refs/tags/v* ]] || exit 1' };
  for (const condition of ['always()', 'failure()', '!cancelled()']) {
    assert.deepEqual(codes(check(tree(t, { [DB]: dbWorkflow({ steps: [guard, { ...MIGRATE, if: condition }] }) }))), ['HFS_DB_DEPLOY_UNGUARDED'], 'migration cannot ignore a failed shell guard');
  }
});

test(`HFS_DB_DEPLOY_UNGUARDED@each deploy job and the checked-out ref are independently constrained`, (t) => {
  const doc = { on: TRIGGER, jobs: { safe: { if: TAG_GUARD, steps: [MIGRATE] }, unsafe: { steps: [MIGRATE] }, reusable: { uses: 'demo/workflows/.github/workflows/db.yml@main' } } };
  const findings = check(tree(t, { [DB]: stringify(doc) }));
  assert.deepEqual(findings.map((finding) => finding.job), ['unsafe', 'reusable']);
  const steps: { uses?: string; run?: string; with?: { ref: string } }[] = [{ ...CHECKOUT, with: { ref: 'main' } }, MIGRATE];
  assert.deepEqual(codes(check(tree(t, { [DB]: dbWorkflow({ if: TAG_GUARD, steps }) }))), ['HFS_DB_DEPLOY_UNGUARDED']);
  steps[0]!.with!.ref = '${{ github.ref }}';
  assert.deepEqual(check(tree(t, { [DB]: dbWorkflow({ if: TAG_GUARD, steps }) })), []);
});

test(`release provenance@malformed workflows fail without throwing and changed package versions recheck images`, (t) => {
  for (const text of ['jobs: [', 'jobs: {deploy: {steps: wrong}}', 'jobs: {deploy: {steps: [null]}}', 'name: images']) {
    assert.deepEqual(codes(check(tree(t, { [IMAGE]: text, [DB]: text }))), ['HFS_RELEASE_TAG_MISMATCH', 'HFS_DB_DEPLOY_UNGUARDED']);
  }
  const fixture = tree(t, { [IMAGE]: imageWorkflow('demo/api:v1.2.2'), 'README.md': 'demo' });
  assert.deepEqual(check(fixture, { inScope: (file: string) => file === 'README.md' }), []);
  assert.deepEqual(codes(check(fixture, { inScope: (file: string) => file === 'package.json' })), ['HFS_RELEASE_TAG_MISMATCH']);
});

test('release provenance: side scopes, runtime and nested products do not inherit root release tags', (t) => {
  assert.deepEqual(releaseProvenanceFindings({}), []);
  assert.deepEqual(releaseProvenanceFindings(), []);
  const fixture = tagged(t, 'v9.9.9', { [IMAGE]: imageWorkflow('demo/api:ci'), [DB]: dbWorkflow() });
  for (const repo of [{ kind: 'runtime', profile: 'app' }, { kind: 'app', profile: 'be' }, { kind: 'app', profile: 'fe' }]) assert.deepEqual(releaseProvenanceFindings({ ...fixture, repo, isRoot: repo.profile === 'app' }), []);
  assert.deepEqual(check(fixture, { isRoot: false }), []);
  const nested = path.join(fixture.repoRoot, 'example');
  fs.mkdirSync(nested);
  fs.writeFileSync(path.join(nested, 'package.json'), JSON.stringify({ version: VERSION }));
  assert.deepEqual(check({ repoRoot: nested, files: ['package.json'] }), []);
});

// The images workflow of the delivery pipeline is reusable: it pushes the immutable commit tag from any ref, and the release name is a
// retag of that digest, after a guard that rejects any ref other than refs/tags/v*.
const RELEASE_GUARD = { name: 'release tag matches package version', if: '${{ inputs.release }}', run: '[[ "$GITHUB_REF" == refs/tags/v* ]] || exit 1\nnode -e "process.exit(0)"' };
const COMMIT_BUILD = { uses: 'docker/build-push-action@0123456789012345678901234567890123456789', with: { context: '.', tags: '${{ steps.names.outputs.repo }}:sha-${{ github.sha }}', push: '${{ inputs.push && matrix.deployed }}' } };
const RETAG = { name: 'tag the release', if: '${{ inputs.release && inputs.push && matrix.deployed }}', run: 'docker buildx imagetools create --tag "$REPO:$GITHUB_REF_NAME" "$REPO:sha-$GITHUB_SHA"' };
const reusableImages = (steps: object[]) => stringify({ name: 'images', on: { workflow_call: { inputs: { push: { type: 'boolean', required: true }, release: { type: 'boolean', required: true } } } }, jobs: { image: { 'runs-on': 'ubuntu-latest', steps } } });

test(`HFS_RELEASE_TAG_MISMATCH@a reusable images workflow pushes sha-<sha> from any ref and retags the release name only behind the guard`, (t) => {
  assert.deepEqual(check(tree(t, { [IMAGE]: reusableImages([CHECKOUT, COMMIT_BUILD]) })), [], 'the commit tag is immutable and per commit');
  assert.deepEqual(check(tree(t, { [IMAGE]: reusableImages([CHECKOUT, RELEASE_GUARD, COMMIT_BUILD, RETAG]) })), []);
  assert.deepEqual(codes(check(tree(t, { [IMAGE]: reusableImages([CHECKOUT, COMMIT_BUILD, RETAG]) }))), ['HFS_RELEASE_TAG_MISMATCH'], 'a retag with no guard before it');
  assert.deepEqual(codes(check(tree(t, { [IMAGE]: reusableImages([CHECKOUT, RETAG, RELEASE_GUARD, COMMIT_BUILD]) }))), ['HFS_RELEASE_TAG_MISMATCH'], 'a guard after the retag guards nothing');
  assert.deepEqual(codes(check(tree(t, { [IMAGE]: reusableImages([CHECKOUT, RELEASE_GUARD, COMMIT_BUILD, { ...RETAG, if: '${{ matrix.deployed }}' }]) }))), ['HFS_RELEASE_TAG_MISMATCH'], 'the retag runs only on a release');
  assert.deepEqual(codes(check(tree(t, { [IMAGE]: reusableImages([CHECKOUT, { ...RELEASE_GUARD, run: 'echo hello' }, COMMIT_BUILD, RETAG]) }))), ['HFS_RELEASE_TAG_MISMATCH'], 'the guard must reject a ref that is not a release tag');
});

test(`HFS_RELEASE_TAG_MISMATCH@the source key: the in-<key> tag is pushed from any ref, a hit retags only commit and source names, a release name still needs the guard`, (t) => {
  const keyed = { ...COMMIT_BUILD, with: { ...COMMIT_BUILD.with, tags: '${{ steps.names.outputs.repo }}:sha-${{ github.sha }}\n${{ steps.key.outputs.in_tag }}\n${{ steps.names.outputs.mirror }}:sha-${{ github.sha }}\n${{ steps.key.outputs.in_tag_mirror }}\n' } };
  const hit = { name: 'reuse the build of this source', run: 'docker buildx imagetools create --tag "$REPO:sha-$GITHUB_SHA" "$REPO@$digest"' };
  const others = { name: 'the other names of this build', run: 'tags=(--tag "$other:sha-$GITHUB_SHA")\ntags+=(--tag "$other:in-$KEY")\ndocker buildx imagetools create "${tags[@]}" "$REPO@$digest"' };
  assert.deepEqual(check(tree(t, { [IMAGE]: reusableImages([CHECKOUT, keyed, hit, others]) })), [], 'a source tag and a commit retag need no release guard');
  assert.deepEqual(check(tree(t, { [IMAGE]: reusableImages([CHECKOUT, RELEASE_GUARD, keyed, hit, others, RETAG]) })), []);
  const named = { ...hit, run: 'docker buildx imagetools create --tag "$REPO:sha-$GITHUB_SHA" --tag "$REPO:$GITHUB_REF_NAME" "$REPO@$digest"' };
  assert.deepEqual(codes(check(tree(t, { [IMAGE]: reusableImages([CHECKOUT, keyed, named]) }))), ['HFS_RELEASE_TAG_MISMATCH'], 'one release name among the commit names needs the guard');
  const latest = { ...keyed, with: { ...keyed.with, tags: '${{ steps.names.outputs.repo }}:sha-${{ github.sha }}\n${{ steps.key.outputs.other }}' } };
  assert.deepEqual(codes(check(tree(t, { [IMAGE]: reusableImages([CHECKOUT, latest]) }))), ['HFS_RELEASE_TAG_MISMATCH'], 'only the key step\'s source tags are admitted beside the commit tag');
});

test(`HFS_RELEASE_TAG_MISMATCH@a tag that is not the commit tag still needs a release guard, and a mutable tag next to the commit tag fails`, (t) => {
  const mutable = { ...COMMIT_BUILD, with: { ...COMMIT_BUILD.with, tags: '${{ steps.names.outputs.repo }}:sha-${{ github.sha }}\n${{ steps.names.outputs.repo }}:latest' } };
  assert.deepEqual(codes(check(tree(t, { [IMAGE]: reusableImages([CHECKOUT, mutable]) }))), ['HFS_RELEASE_TAG_MISMATCH']);
  const branchTag = { ...COMMIT_BUILD, with: { ...COMMIT_BUILD.with, tags: '${{ steps.names.outputs.repo }}:${{ github.ref_name }}' } };
  assert.deepEqual(codes(check(tree(t, { [IMAGE]: reusableImages([CHECKOUT, branchTag]) }))), ['HFS_RELEASE_TAG_MISMATCH'], 'no guard, no release name');
  assert.deepEqual(check(tree(t, { [IMAGE]: reusableImages([CHECKOUT, { ...branchTag, if: "${{ startsWith(github.ref, 'refs/tags/v') }}" }]) })), []);
});
