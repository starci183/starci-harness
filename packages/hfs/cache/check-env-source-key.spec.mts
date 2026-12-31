// Spec: `app check --env local|prod` and the source key of a harness package (contexts/work/lane.md).
//  - a harness or tool package is keyed by the source digest its manifest carries, so the local-registry build and the npm build of one source yield identical keys, and a source change yields different ones;
//  - the findings only a local-registry loop causes are listed once, by failure-codes.yaml (`localOnly`): `local` reports them, `prod` blocks them, and a code error is red in both;
//  - the managed hook, the CI templates and the release gate judge as prod.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SOURCE_FIELD } from './lockfile.mjs';
import { keyWithReads, readsContext } from './package-closure.mjs';
import { hashText } from './hash.mjs';
import { APP_CHECK_COMMAND } from '../release/gate.mjs';
import { ciWorkflowCommands } from '../managed/ci-commands.mjs';
import { pinFindings } from '../runtime/scripts/hfs/pin-findings.mjs';
import { CHECK_ENVS, checkEnvOf, judgedForEnv, localOnlyCodes, localReported, localVerdictLine, type EnvFinding } from '../runtime/scripts/hfs/check-env.mjs';

type Build = { readonly version: string; readonly source?: string; readonly registry: 'npm' | 'local' };

const lockEntry = (name: string, build: Build): object => ({
  version: build.version,
  integrity: `sha512-${hashText(`${name}@${build.version}`)}`,
  resolved: build.registry === 'npm' ? `https://registry.npmjs.org/${name}/-/x-${build.version}.tgz` : `http://127.0.0.1:4873/${name}/-/x-${build.version}.tgz`,
});

/** An app with the given packages installed: each in its `node_modules` with the manifest the build packed, and in the lockfile. */
function app(t: { after(fn: () => void): void }, builds: Record<string, Build>): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'starci-env-source-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const packages: Record<string, object> = { '': { name: 'demo' } };
  for (const [name, build] of Object.entries(builds)) {
    const dir = path.join(root, 'node_modules', ...name.split('/'));
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name, version: build.version, ...(build.source === undefined ? {} : { [SOURCE_FIELD]: build.source }) }));
    packages[`node_modules/${name}`] = lockEntry(name, build);
  }
  fs.writeFileSync(path.join(root, 'package-lock.json'), JSON.stringify({ lockfileVersion: 3, packages }));
  return root;
}

const SOURCE = 'a'.repeat(64);
const NPM = (source: string | null = SOURCE): Record<string, Build> => ({
  '@starci/hfs': { version: '6.2.2', registry: 'npm', ...(source === null ? {} : { source }) },
  '@starci/eslint-canon-be': { version: '3.19.4', registry: 'npm', ...(source === null ? {} : { source: `${source}b` }) },
  '@starci/jest-preset': { version: '2.8.0', registry: 'npm', ...(source === null ? {} : { source: `${source}c` }) },
});
const LOCAL = (source: string | null = SOURCE): Record<string, Build> => Object.fromEntries(Object.entries(NPM(source)).map(([name, build]) => [name, { ...build, version: `${build.version}-local.3`, registry: 'local' as const }]));

test('the local-registry build and the npm build of one source yield identical keys', (t) => {
  const npm = app(t, NPM());
  const local = app(t, LOCAL());
  const reads = { packages: ['node_modules/@starci/eslint-canon-be', 'node_modules/@starci/jest-preset'], files: [] };
  assert.equal(keyWithReads('base', reads, readsContext(local, () => undefined)), keyWithReads('base', reads, readsContext(npm, () => undefined)));
});

test('a source change yields different keys in either build', (t) => {
  const before = app(t, LOCAL(SOURCE));
  const after = app(t, LOCAL('c'.repeat(64)));
  const reads = { packages: ['node_modules/@starci/jest-preset'], files: [] };
  assert.notEqual(keyWithReads('base', reads, readsContext(before, () => undefined)), keyWithReads('base', reads, readsContext(after, () => undefined)));
  const npmAfter = app(t, NPM('c'.repeat(64)));
  assert.notEqual(keyWithReads('base', reads, readsContext(before, () => undefined)), keyWithReads('base', reads, readsContext(npmAfter, () => undefined)));
});

const EXPECTED_LOCAL_ONLY = ['FE_I18N_LOCALE_MISSING', 'HFS_APP_GALLERY_ROUTE_AMBIGUOUS', 'HFS_BRAND_PROMPT_INVALID', 'HFS_CANON_PIN_DRIFT', 'HFS_CONCEPT_UNCATALOGUED', 'HFS_MCP_TOOLS_SNAPSHOT_MISSING', 'HFS_SOPS_CATCH_ALL', 'HFS_SOPS_MEMBER_RECIPIENTS', 'HFS_SOPS_RECIPIENTS', 'HFS_SOPS_RECIPIENT_UNDECLARED'];

test('the local-only finding set is the one list of failure-codes.yaml', () => {
  assert.deepEqual([...localOnlyCodes()].sort(), [...EXPECTED_LOCAL_ONLY].sort());
  assert.deepEqual(CHECK_ENVS, ['local', 'prod']);
  assert.equal(checkEnvOf(undefined), 'local', 'local is the default');
  assert.equal(checkEnvOf('prod'), 'prod');
  assert.equal(checkEnvOf('staging'), undefined);
});

const pins = { '@starci/grammar': { version: '0.25.1', group: 'starci', side: 'fe', source: 'x' } } as unknown as Parameters<typeof pinFindings>[0]['pins'];

/** The findings of a package.json pinning grammar at `spec`, whose lockfile locked grammar at `locked` when given. */
function pinned(t: { after(fn: () => void): void }, spec: string, locked?: { version: string; resolved: string }): ReturnType<typeof pinFindings> {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'starci-env-pins-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ dependencies: { '@starci/grammar': spec } }));
  if (locked !== undefined) fs.writeFileSync(path.join(root, 'package-lock.json'), JSON.stringify({ packages: { 'node_modules/@starci/grammar': locked } }));
  return pinFindings({ repoRoot: root, files: ['package.json'], profile: 'fe', pins });
}

test('local tolerates exactly the listed local findings, prod blocks them, and a code error is red in both', (t) => {
  const drift = pinned(t, '0.25.2', { version: '0.25.2', resolved: 'http://127.0.0.1:4873/@starci/grammar/-/grammar-0.25.2.tgz' });
  const wrong = pinned(t, '^0.25.0', { version: '0.25.0', resolved: 'http://127.0.0.1:4873/@starci/grammar/-/grammar-0.25.0.tgz' });
  const published = pinned(t, '0.25.2', { version: '0.25.2', resolved: 'https://registry.npmjs.org/@starci/grammar/-/grammar-0.25.2.tgz' });
  assert.equal(drift.length, 1);
  assert.equal(drift[0]?.local, true, 'a pin the lockfile resolved from the local registry is caused by the local loop alone');
  assert.equal(wrong[0]?.local, undefined, 'a range pin is a real drift');
  assert.equal(published[0]?.local, undefined, 'the same version resolved from npm is a real drift');
  const lint: EnvFinding = { code: 'LINT_NEW_CODE_FINDING', level: 'error', local: true };
  const types: EnvFinding = { code: 'TS2322', level: 'error' };
  const suite: EnvFinding = { code: 'CI_PARITY_STEP_FAILED', level: 'error' };
  const all: EnvFinding[] = [...drift, ...wrong, lint, types, suite];
  const local = judgedForEnv(all, 'local');
  const reported = (finding: EnvFinding): boolean => finding.report === true;
  assert.deepEqual(local.filter(reported).map((finding) => finding.code), [drift[0]?.code]);
  assert.deepEqual(localReported(local).length, 1);
  assert.equal(local.filter((finding) => finding.level === 'error' && !reported(finding)).length, all.length - 1, 'wrong pins, lint, types and test errors stay red');
  assert.equal(judgedForEnv([lint], 'local')[0]?.report, undefined, 'a code outside the list is never softened, whatever it carries');
  assert.equal(judgedForEnv(all, 'prod').filter(reported).length, 0, 'prod blocks every finding');
  assert.match(localVerdictLine(localReported(local)) ?? '', /^gate: green for local \(not pushable\), 1 local finding\(s\) report-only/u);
  assert.equal(localVerdictLine([]), null);
});

test('the managed hook, the CI templates and the release gate judge as prod', () => {
  const templates = new URL('../templates/app/', import.meta.url);
  const read = (file: string): string => fs.readFileSync(new URL(file, templates), 'utf8');
  assert.match(read('hooks/husky/pre-push'), /^node node_modules\/starci-harness\/dist\/main\.js app check --env prod --push-refs "\$refs"$/mu);
  for (const flavour of ['ci-workflows']) {
    const ci = read(`${flavour}/github/workflows/ci.yml`);
    // The format step is rendered by managed/ci-commands.mts (`ciFormatRun`: an off gate renders an echo instead, contexts/work/lane.md): the placeholder stands for a command that judges as prod.
    const rendered = ciWorkflowCommands({ files: [], read: () => { throw Object.assign(new Error('absent'), { code: 'ENOENT' }); } });
    const runs = ci.split('\n').filter((line) => /starci app check\b/u.test(line) && !line.trimStart().startsWith('#'));
    assert.ok(runs.length > 0 || ci.includes('{{ciFormatRun}}'));
    for (const line of runs) assert.match(line, /--env prod$/u, line);
    assert.match(rendered.ciFormatRun ?? '', /--env prod$/u);
    assert.match(rendered.ciBootRun ?? '', /starci app ci boot$/u);
  }
  assert.deepEqual(APP_CHECK_COMMAND.slice(-2), ['--env', 'prod']);
});
