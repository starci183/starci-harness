// proves: HFS_CANON_PIN_DRIFT
// proves: HFS_CANON_PIN_DRIFT
// The canon pins: the bundled file pins no command line, the CLI that runs @starci/hfs supplies the starci-harness row, every
// @starci row names its folder's version here, and the runtime copies the canon packages carry are the same bytes. It is also what the specs that
// run on a table of their own (helpers/spec-pins.mts) lean on: their table is this one but for the numbers of the @starci packages, and those numbers
// reach nothing of an app but its manifests.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseYaml } from '../runtime/engine/yaml.mjs';
import { HARNESS_PACKAGE, bundledPins, canonPins } from '../runtime/scripts/hfs/canon-pins.mjs';
import { checkRepo } from '../runtime/scripts/hfs/check.mjs';
import { pipelineFindings } from '../runtime/scripts/hfs/rules/pipeline.mjs';
import { meetsPin } from '../runtime/scripts/lib/pin-range.mjs';
import { init } from '../runtime/scripts/api/git/init.mjs';
import { bundledPresets } from '../managed/index.mjs';
import { OWN_PACKAGE } from '../cache/rule-digest.mjs';
import { addKind } from '../scaffold/add.mjs';
import { scaffoldApp } from '../scaffold/app.mjs';
import type { CanonPins } from '../runtime/scripts/hfs/canon-pins.mjs';
import { specPins } from './helpers/spec-pins.mjs';
import { mkdtemp } from './helpers/tmpdir.mjs';

/** The packages pinned by a same-minor range (contexts/harness/publish/family.yaml): the Grammar family and the two canons. */
const RANGED = ['@starci/grammar', '@starci/eslint-grammar', '@starci/eslint-canon-be', '@starci/eslint-canon-fe'];

const REPOSITORY = path.resolve(import.meta.dirname, '..', '..', '..');
const COPY = 'runtime/knowledge/hfs/canon-pins.yaml';
const COPIES = ['eslint-canon-be', 'eslint-canon-fe', 'eslint-grammar'];
const HARNESS = { version: '1.1.0-alpha.3' };

test('the bundled pins carry no starci-harness row: the CLI is pinned by the CLI that runs this package', () => {
  assert.equal(Object.hasOwn(bundledPins(), HARNESS_PACKAGE), false);
  assert.equal(Object.hasOwn(canonPins(), HARNESS_PACKAGE), false);
  assert.deepEqual(canonPins({ harness: HARNESS })[HARNESS_PACKAGE], { version: HARNESS.version, group: 'starci', install: 'registry', side: 'both' });
});

test('every @starci pin names its folder in starci-harness at the version there', () => {
  const rows = Object.entries(bundledPins()).filter(([name, pin]) => name.startsWith('@starci/') || pin.source !== undefined);
  assert.ok(rows.length > 0);
  for (const [name, pin] of rows) {
    assert.ok(pin.source !== undefined, `${name} names no source`);
    const source = pin.source as string; // the filter above keeps only rows with a source path
    const manifest = JSON.parse(fs.readFileSync(path.join(REPOSITORY, source), 'utf8')); // reason: parsed package.json
    assert.equal(manifest.name, name, source);
    if (pin.range === undefined) {
      assert.equal(pin.version, manifest.version, `${name} is pinned at ${pin.version}, ${source} is ${manifest.version}`);
      continue;
    }
    // A ranged row (the Grammar family and the canons): a patch of the folder stays inside the range, so it needs no new pin.
    assert.ok(RANGED.includes(name), `${name}: only the Grammar family and the canons pin a range; @starci/hfs stays exact`);
    assert.equal(pin.range, `~${pin.version}`, `${name}: the range starts at the pinned version`);
    assert.ok(meetsPin(pin.range, manifest.version), `${name} is pinned at ${pin.range}, ${source} is ${manifest.version}: a minor bump raises the range`);
  }
});

test('the canon packages carry no copy of the pins: they read them from the installed @starci/hfs, their same-minor peer, which admits this hfs', () => {
  const hfs = JSON.parse(fs.readFileSync(path.join(REPOSITORY, 'packages', 'hfs', 'package.json'), 'utf8')).version; // reason: parsed package.json
  for (const pkg of COPIES) {
    assert.equal(fs.existsSync(path.join(REPOSITORY, 'packages', pkg, COPY)), false, `packages/${pkg}/${COPY}`);
    const manifest = JSON.parse(fs.readFileSync(path.join(REPOSITORY, 'packages', pkg, 'package.json'), 'utf8')); // reason: parsed package.json
    const range = manifest.peerDependencies?.['@starci/hfs'] ?? '';
    assert.match(range, /^~\d+\.\d+\.\d+$/u, `${pkg} peers @starci/hfs by a same-minor range`);
    // contexts/harness/publish/family.yaml: every hfs minor cuts every canon that peers it, the Grammar lint included, in the commit that raises hfs.
    assert.ok(meetsPin(range, hfs), `${pkg} peers @starci/hfs ${range}, which excludes this hfs ${hfs}: raise the peer range and cut ${pkg} with the hfs minor`);
  }
});

test('contexts/package/stack/pins.yaml names every @starci package at its bundled pin and pins no command line either', () => {
  const stack = parseYaml(fs.readFileSync(path.join(REPOSITORY, 'contexts', 'package', 'stack', 'pins.yaml'), 'utf8')).pins;
  assert.equal(Object.hasOwn(stack, HARNESS_PACKAGE), false);
  for (const [name, pin] of Object.entries(bundledPins()).filter(([, row]) => row.group === 'starci')) assert.deepEqual([stack[name]?.version, stack[name]?.range], [pin.version, pin.range], name);
});

test(`HFS_CANON_PIN_DRIFT@starci-harness is judged against the CLI that runs the check, never a bundled pin`, (t) => {
  const repoRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-proof-harness-pin-'));
  t.after(() => fs.rmSync(repoRoot, { recursive: true, force: true }));
  fs.writeFileSync(path.join(repoRoot, 'hfs.json'), JSON.stringify({ hfs: 3, kind: 'app', project: 'proof', sides: { be: { apps: [{ name: 'api', kind: 'api' }] }, fe: { apps: [{ name: 'web', kind: 'next' }] } } }));
  fs.mkdirSync(path.join(repoRoot, 'be'));
  fs.mkdirSync(path.join(repoRoot, 'fe'));
  const declare = (version: string) => fs.writeFileSync(path.join(repoRoot, 'package.json'), JSON.stringify({ private: true, devDependencies: { [HARNESS_PACKAGE]: version } }));
  const drift = (harness: { version: string } | undefined) => checkRepo({ repoRoot, harness, files: ['hfs.json', 'package.json'] }).findings
    .filter((finding) => finding.code === 'HFS_CANON_PIN_DRIFT').map(({ dependency, pinned, declared }) => ({ dependency, pinned, declared }));

  declare('1.1.0-alpha.2');
  assert.deepEqual(drift(HARNESS), [{ dependency: HARNESS_PACKAGE, pinned: HARNESS.version, declared: '1.1.0-alpha.2' }]);
  assert.deepEqual(drift({ version: '1.1.0-alpha.2' }), [], 'the app declares the CLI that judges it');
  assert.deepEqual(drift(undefined), [], 'run without a CLI, nothing judges the app\'s starci-harness');
});

test('HFS_CI_LINT_GATE_MISSING: a CI step naming a starci-harness version names the CLI that runs the check', (t) => {
  const repoRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-proof-harness-ci-'));
  t.after(() => fs.rmSync(repoRoot, { recursive: true, force: true }));
  fs.mkdirSync(path.join(repoRoot, '.github', 'workflows'), { recursive: true });
  const findings = (version: string) => {
    fs.writeFileSync(path.join(repoRoot, '.github/workflows/ci.yml'), `steps:\n  - run: npx starci-harness@${version} app check --gate lint\n`);
    return pipelineFindings({ repoRoot, files: ['.github/workflows/ci.yml'], harness: HARNESS }).map((finding) => finding.code);
  };
  assert.deepEqual(findings(HARNESS.version), []);
  assert.deepEqual(findings('1.1.0-alpha.2'), ['HFS_CI_LINT_GATE_MISSING']);
});

/** A table without the numbers of the @starci packages, nor the two fields nothing reads to judge or write an app. */
const withoutOwnNumbers = (pins: CanonPins) => Object.fromEntries(Object.entries(pins).map(([name, { why: _why, source: _source, ...row }]) =>
  [name, name.startsWith('@starci/') ? { ...row, version: null, ...(row.range === undefined ? {} : { range: null }) } : row]));

test('the table the specs run against is the canon one but for the numbers of the @starci packages', () => {
  assert.deepEqual(withoutOwnNumbers(specPins()), withoutOwnNumbers(bundledPins()), 'change src/fixtures/pins/knowledge/hfs/canon-pins.yaml with the row of the canon');
  for (const [name, pin] of Object.entries(specPins())) if (pin.range !== undefined) assert.equal(pin.range, `~${pin.version}`, name);
});

test('the numbers of the canon reach the manifests of an app and nothing else of it, and the app they write meets them', (t) => {
  const at = Date.parse('2026-10-25T00:00:00Z');
  const appAt = (pins?: CanonPins) => {
    const { root } = scaffoldApp({
      name: 'demo', into: mkdtemp(t, 'hfs-canon-pins-'), harness: HARNESS, ...(pins ? { pins } : {}), presets: bundledPresets(), initGit: init, now: () => new Date(at),
      lock: (dir) => { fs.writeFileSync(path.join(dir, 'package-lock.json'), '{}\n'); return { ok: true }; },
    });
    // A job needs the worker service the owner declares first.
    const stack = path.join(root, '.starcistacks/prod/app/infra/swarm/stack.yaml');
    fs.writeFileSync(stack, fs.readFileSync(stack, 'utf8').replace(/\nnetworks:\n/, `\n  worker:\n    image: "demo/worker:v0.0.0@sha256:${'0'.repeat(64)}"\n    networks: [app]\nnetworks:\n`));
    addKind({ repoRoot: root, pins, noun: 'cli', name: 'migrate', now: () => at + 30_000 });
    addKind({ repoRoot: root, pins, noun: 'job', name: 'digest', options: { noTypes: true }, now: () => at + 60_000 });
    const files = fs.readdirSync(root, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile())
      .map((entry) => path.relative(root, path.join(entry.parentPath, entry.name)).replaceAll('\\', '/')).filter((file) => !file.startsWith('.git/')).sort();
    const findings = checkRepo({ repoRoot: root, harness: HARNESS, ...(pins ? { pins } : {}), files }).findings.map(({ code, path: file, message }) => ({ code, file, message }));
    return { root, files, findings, read: (file: string) => fs.readFileSync(path.join(root, file), 'utf8') };
  };
  const canon = appAt(), spec = appAt(specPins(HARNESS));
  assert.deepEqual(canon.files, spec.files);
  // A sealed file differs at every sealing, whatever the pins say.
  const moved = canon.files.filter((file) => !file.endsWith('.enc') && canon.read(file) !== spec.read(file));
  assert.ok(moved.includes('package.json') && moved.includes('fe/gallery/package.json'), moved.join(', '));
  assert.deepEqual(moved.filter((file) => path.posix.basename(file) !== 'package.json'), []);
  const pins = canonPins({ harness: HARNESS });
  for (const file of moved) {
    const manifest = JSON.parse(canon.read(file)); // reason: parsed package.json
    for (const [name, version] of Object.entries({ ...manifest.dependencies, ...manifest.devDependencies })) if (Object.hasOwn(pins, name)) assert.equal(version, pins[name]!.version, `${file}: ${name}`);
  }
  assert.deepEqual(canon.findings.filter((finding) => finding.code === 'HFS_CANON_PIN_DRIFT'), []);
  assert.deepEqual(canon.findings, spec.findings);
});

test('the name the rule digests give this package is the one of its manifest', () => {
  assert.equal(path.join(OWN_PACKAGE.folder, 'package.json'), path.join(REPOSITORY, 'packages', 'hfs', 'package.json'));
  assert.equal(JSON.parse(fs.readFileSync(path.join(OWN_PACKAGE.folder, 'package.json'), 'utf8')).name, OWN_PACKAGE.name);
});
