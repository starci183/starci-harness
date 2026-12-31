// proves: HFS_SLOT_UNDECLARED
// proves: HFS_SLOT_UNDECLARED
// proves: HFS_SLOT_AMBIGUOUS
// proves: HFS_SLOT_AMBIGUOUS
// proves: HFS_SLOT_NOT_ENABLED
// proves: HFS_SLOT_NOT_ENABLED
// proves: HFS_FORBIDDEN_PRESENT
// proves: HFS_FORBIDDEN_PRESENT
// proves: HFS_TRACKED_MUST_BE_IGNORED
// proves: HFS_TRACKED_MUST_BE_IGNORED
// `slot-undeclared`, the slot ownership of every tracked path, as the app check (scripts/hfs/check/check.mts, the bundled copy) judges it: it refuses a path no slot owns, a
// path two slots own equally, a path of an opt-in slot nobody declared, a tracked path of a forbidden slot and a tracked path of an ignored slot, and
// accepts the owned path. The ambiguous path needs a manifest with a gap: the shipped manifest has none (the loader refuses two
// slots that claim the same pattern text, but not two patterns that differ only in the name of a variable), so that case loads the shipped manifest plus
// two such slots.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseYaml } from '../../../engine/yaml.mjs';
import { checkRepo } from './check.mjs';
import { loadSlotManifest } from '../slot/slots.mjs';
import { APP } from '../../../../test/helpers/hfs-cli-fixture.mjs';
import type { AppDeclaration } from '../../../../test/helpers/hfs-cli-fixture.mjs';

const RUNTIME = path.resolve(import.meta.dirname, '..', '..', '..');
const APP_MANIFEST = loadSlotManifest({ root: RUNTIME });

/** The shipped manifest plus two slots, copies of `app.build-output`, whose patterns `twin/<left>/` and `twin/<right>/` own the same paths at the same specificity. */
function manifestWithGap() {
  const doc = parseYaml(fs.readFileSync(path.join(RUNTIME, 'knowledge', 'hfs', 'slots.json'), 'utf8'));
  const template = doc.slots.find((slot: { id: string }) => slot.id === 'app.build-output');
  doc.slots.push({ ...template, id: 'app.build-output.left', path: 'twin/<left>/' }, { ...template, id: 'app.build-output.right', path: 'twin/<right>/' });
  return loadSlotManifest({ text: JSON.stringify(doc) });
}
const APP_GAP = manifestWithGap();

const REPO_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-slot-ownership-'));
test.after(() => fs.rmSync(REPO_ROOT, { recursive: true, force: true }));

/** The findings of the app check over the tracked `files` (no disk tree), for an app declared as `declaration`. */
const appFindings = (files: string[], manifest = APP_MANIFEST, declaration: AppDeclaration = APP) => checkRepo({ repoRoot: REPO_ROOT, root: RUNTIME, manifest, declaration: { ...structuredClone(declaration) }, files, tree: false }).findings;
const withCode = (findings: { code: string; path?: unknown }[], code: string) => findings.filter((finding) => finding.code === code).map((finding) => finding.path);

const WEBHOOK = 'be/src/features/webhooks/gateway/transport/http/gateway.webhook.ts';
const WITH_WEBHOOKS = { ...APP, sides: { ...APP.sides, be: { ...APP.sides.be, patterns: ['webhooks'] } } };

test(`app check refuses a path no slot owns and accepts an owned path`, () => {
  assert.deepEqual(withCode(appFindings(['be/src/stray/thing.ts', 'be/src/stray/other.ts']), 'HFS_SLOT_UNDECLARED'), ['be/src/stray/']);
  assert.deepEqual(withCode(appFindings(['be/src/modules/domain/stock/index.ts']), 'HFS_SLOT_UNDECLARED'), []);
});

test(`app check refuses a path two slots own equally and accepts the shipped manifest`, () => {
  assert.deepEqual(withCode(appFindings(['twin/one/a.json'], APP_GAP), 'HFS_SLOT_AMBIGUOUS'), ['twin/one/a.json']);
  assert.deepEqual(withCode(appFindings(['coverage/a.json'], APP_GAP), 'HFS_SLOT_AMBIGUOUS'), []);
  assert.deepEqual(withCode(appFindings(['twin/one/a.json']), 'HFS_SLOT_AMBIGUOUS'), []);
});

test(`app check refuses a path of an opt-in slot nobody declared and accepts a declared one; a kind's slot is said once, on hfs.json`, () => {
  const platform = 'be/src/modules/events/sales/order-placed.event.ts';
  assert.deepEqual(withCode(appFindings([platform]), 'HFS_SLOT_NOT_ENABLED'), [platform]);
  assert.deepEqual(withCode(appFindings([WEBHOOK]), 'HFS_SLOT_NOT_ENABLED'), []);
  assert.equal(appFindings([WEBHOOK]).filter((finding) => finding.code === 'BE_KIND_DECLARATION' && /webhooks/u.test(String((finding as { message?: unknown }).message))).length, 1);
  assert.deepEqual(withCode(appFindings([WEBHOOK], APP_MANIFEST, WITH_WEBHOOKS), 'HFS_SLOT_NOT_ENABLED'), []);
});

test(`app check refuses a tracked path of a forbidden slot and accepts an allowed one`, () => {
  assert.deepEqual(withCode(appFindings(['be/.sops.yaml']), 'HFS_FORBIDDEN_PRESENT'), ['be/.sops.yaml']);
  assert.deepEqual(withCode(appFindings(['.sops.yaml']), 'HFS_FORBIDDEN_PRESENT'), []);
});

test(`app check refuses a tracked e2e workflow (slot app.ci-e2e is forbidden: no workflow runs a world layer) and accepts ci.yml`, () => {
  assert.deepEqual(withCode(appFindings(['.github/workflows/e2e.yml', '.github/workflows/ci.yml']), 'HFS_FORBIDDEN_PRESENT'), ['.github/workflows/e2e.yml']);
});

test(`app check accepts the delivery scripts of the app root and refuses an unowned file beside them`, () => {
  assert.deepEqual(withCode(appFindings(['scripts/env-sync.mts', 'scripts/with-secrets.mts']), 'HFS_SLOT_UNDECLARED'), []);
  assert.deepEqual(withCode(appFindings(['scripts/notes/unowned.txt']), 'HFS_SLOT_UNDECLARED'), ['scripts/notes/']);
});

test(`app check accepts the integration test-support scripts and refuses what is not a script of that folder`, () => {
  assert.deepEqual(withCode(appFindings(['scripts/integration/queue-cutover-sandbox.mts']), 'HFS_SLOT_UNDECLARED'), []);
  const refused = ['scripts/integration/notes.txt', 'scripts/integration/nested/sandbox.mts', 'scripts/test/sandbox.mts'];
  assert.deepEqual(withCode(appFindings(refused), 'HFS_SLOT_UNDECLARED'), ['scripts/integration/notes.txt', 'scripts/integration/nested/', 'scripts/test/']);
});

test(`app check refuses a tracked path of an ignored slot and accepts a tracked one`, () => {
  assert.deepEqual(withCode(appFindings(['coverage/a.json']), 'HFS_TRACKED_MUST_BE_IGNORED'), ['coverage/a.json']);
  assert.deepEqual(withCode(appFindings(['README.md']), 'HFS_TRACKED_MUST_BE_IGNORED'), []);
});
