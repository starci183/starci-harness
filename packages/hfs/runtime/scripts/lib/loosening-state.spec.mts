// A loosening is always red, and the tree is judged as it stands (`bypass-marker`). The state check
// (scripts/lib/loosening-state.mts, the runtime's loosening-state self-check) reads files, never history: a deleted file and its spec, a re-pointed
// row, reworded text or a removed obsolete validation are not loosenings because nothing records what was there before. These specs prove the
// forms it refuses, the look-alikes it leaves alone, the lists it holds to the canon and the manifest, the thresholds, the exception files and the
// digest of the manifest. The forbidden spellings live in test/fixtures/loosening/, the declared fixture folder of knowledge/hfs/design-truths.yaml.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseYaml } from '../../engine/yaml.mjs';
import { stateFindings, readTruths, readTruthsPins, truthsDigest, inScope, findingLine } from './loosening-state.mjs';
import { lexSource } from './js-lex.mjs';
import { FORBIDDEN, LOOKALIKES } from '../../../test/fixtures/loosening/forms.mjs';
import { FORBIDDEN_INDEX, LOOKALIKES_INDEX } from '../../../test/fixtures/bypass-index.mjs';
import { ADVERSARIAL, SAFE } from '../../../test/fixtures/loosening/adversarial.mjs';

// reason: the design-truths manifest is YAML parsed from disk; its members are read and rebuilt by the specs below.
type Parsed = any;

const TRUTHS_TEXT = fs.readFileSync(new URL('../../knowledge/hfs/design-truths.yaml', import.meta.url), 'utf8');
const TRUTHS = parseYaml(TRUTHS_TEXT);

/** The findings of a tree { [file]: text } under the manifest `truths` and the canon `canon`. */
const scan = (tree: Record<string, string>, { truths = TRUTHS, canon = {}, lists = true }: { truths?: Parsed; canon?: Parsed; lists?: boolean } = {}) => stateFindings({ files: Object.keys(tree), read: (file) => tree[file] ?? null, truths, canon, lists });
const kinds = (found: Array<{ kind: string }>) => found.map((entry) => entry.kind);
const withTruths = (extra: Parsed) => ({ ...TRUTHS, truths: [...TRUTHS.truths, extra] });

for (const form of [...FORBIDDEN, ...FORBIDDEN_INDEX]) {
  test(`red: ${form.id}`, () => {
    const found = scan({ [form.file]: form.text });
    assert.ok(found.some((entry) => entry.kind === form.kind && (form.detail === undefined || entry.detail.includes(form.detail))), `${form.id}: ${found.map(findingLine).join('; ') || 'no finding'}`);
  });
}

for (const form of ADVERSARIAL) {
  test(`red (adversarial): ${form.id}`, () => {
    const found = scan({ [form.file]: form.text }, { canon: {} });
    assert.ok(found.some((entry) => entry.kind === form.kind && (form.detail === undefined || entry.detail.includes(form.detail))), `${form.id}: ${found.map(findingLine).join('; ') || 'no finding'}`);
  });
}

for (const near of SAFE) {
  test(`not red (near miss): ${near.id}`, () => {
    assert.deepEqual(scan({ [near.file]: near.text }).map(findingLine), []);
  });
}

for (const lookalike of [...LOOKALIKES, ...LOOKALIKES_INDEX]) {
  test(`not red: ${lookalike.id}`, () => {
    assert.deepEqual(scan({ [lookalike.file]: lookalike.text }).map(findingLine), []);
  });
}

test('the check reads the tree and nothing else: a deleted file with its spec, a re-pointed row and reworded text leave no finding', () => {
  const before = { 'scripts/checks/old.mjs': 'export const a = 1;\n', 'packages/x/src/old.spec.mjs': "test('a', () => {});\n", 'knowledge/hfs/rules.yaml': 'rules:\n  - {id: R1, proves: [{path: packages/x/src/old.spec.mjs}]}\n' };
  const after = { 'knowledge/hfs/rules.yaml': 'rules:\n  - {id: R1, proves: [{path: packages/x/src/new.spec.mjs}]}\n', 'packages/x/src/new.spec.mjs': "test('a', () => {});\n", 'docs/a.md': 'The text says it differently now.\n' };
  assert.deepEqual(scan(before), []);
  assert.deepEqual(scan(after), []);
  assert.deepEqual(scan({}), [], 'an obsolete validation removed from a check leaves a tree with nothing to flag');
});

test('a loosening that stands is found whatever its age: the same tree gives the same findings every time', () => {
  const tree = { 'codecov.yml': 'ignore:\n  - "src/new/**"\n', 'scripts/x.mjs': '// @ts-nocheck\n' };
  assert.deepEqual(scan(tree), scan({ ...tree }));
  assert.deepEqual(kinds(scan(tree)).sort(), ['bypass', 'list-extra']);
});

const CANON = (by: string, items: string[]) => ({ derive: () => ({ by, items }) });

test('a list entry is green when the canon derives it for that file and the manifest names the derivation; an extra entry is red', () => {
  const tree = { 'codecov.yml': 'ignore:\n  - "be/**/*.module.ts"\n  - "be/src/extra.ts"\n' };
  const found = scan(tree, { canon: CANON('coverage-scope', ['be/**/*.module.ts']) });
  assert.deepEqual(found.map((entry) => entry.detail), ['ignore: be/src/extra.ts']);
});

test('an ignore that duplicates a broad glob is red unless the manifest lists it: a broad entry does not cover a narrower one', () => {
  const tree = { 'codecov.yml': 'ignore:\n  - "be/**"\n  - "be/src/a.ts"\n' };
  const derived = scan(tree, { canon: CANON('coverage-scope', ['be/**']) });
  assert.deepEqual(derived.map((entry) => entry.detail), ['ignore: be/src/a.ts']);
  const listing = withTruths({ id: 'x', cite: { rule: 'bypass-marker' }, says: 'x', allows: [{ list: 'coverage-exclusions', file: 'codecov.yml', entries: ['be/src/a.ts'] }] });
  assert.deepEqual(scan(tree, { truths: listing, canon: CANON('coverage-scope', ['be/**']) }), []);
  assert.equal(scan({ 'examples/a/codecov.yml': tree['codecov.yml'] as string }, { truths: listing, canon: CANON('coverage-scope', ['be/**']) }).length, 1, 'the entry holds for the file the manifest names, not for another');
});

test('a derivation the manifest does not name allows nothing', () => {
  const tree = { 'codecov.yml': 'ignore:\n  - "be/**"\n' };
  assert.deepEqual(scan(tree, { canon: CANON('not-in-the-manifest', ['be/**']) }).length, 1);
  assert.deepEqual(scan(tree, { canon: CANON('coverage-scope', ['be/**']) }), []);
});

test('the build output the canon declares outside every gate is not a list loosening, spelled any way', () => {
  const tree = { '.prettierignore': 'node_modules/\n**/dist/**\ncoverage\n./reports/\n*.tsbuildinfo\n', 'sonar-project.properties': 'sonar.exclusions=**/dist/**,**/coverage/**,**/node_modules/**\n' };
  assert.deepEqual(scan(tree), []);
});

test('a placeholder of a template is not an entry', () => {
  assert.deepEqual(scan({ 'sonar-project.properties': 'sonar.exclusions={{sonarExclusions}}\nsonar.coverage.exclusions={{coverageExclusions}}\n' }), []);
});

test('thresholds: a gate limit of the Sonar gate must equal the manifest, a floor lowered or a ceiling raised is red, the same number is not', () => {
  const file = 'knowledge/sonar-gate.yaml';
  assert.deepEqual(scan({ [file]: 'newCode:\n  coverage:\n    minPercent: 80\n  duplication:\n    maxPercent: 3\n  issues:\n    max: 0\n' }), []);
  assert.deepEqual(scan({ [file]: 'newCode:\n  coverage:\n    minPercent: 79\n' }).map((entry) => entry.detail), ['newCode.coverage.minPercent 79']);
  assert.deepEqual(scan({ [file]: 'newCode:\n  duplication:\n    maxPercent: 5\n' }).map((entry) => entry.detail), ['newCode.duplication.maxPercent 5']);
  assert.deepEqual(scan({ [file]: 'overall:\n  issues:\n    max: 4\n' }).map((entry) => entry.detail), ['overall.issues.max 4']);
});

test('thresholds: each coverage number of the Sonar gate keeps its own floor by its key path: the patch, the file, every tier', () => {
  const file = 'knowledge/sonar-gate.yaml';
  const tiers = (a: number, b: number, c: number, file50 = 50) => `overall:\n  coverage:\n    minPercent: ${file50}\n    tiers:\n      A:\n        lines: ${a}\n        branches: 80\n      B:\n        lines: ${b}\n        branches: 65\n      C:\n        lines: ${c}\n    business:\n      lines: 60\n`;
  assert.deepEqual(scan({ [file]: tiers(85, 75, 60) }), [], 'the canon numbers');
  assert.deepEqual(scan({ [file]: tiers(90, 80, 70) }), [], 'a raised bar is never a loosening');
  assert.deepEqual(scan({ [file]: tiers(60, 75, 60) }).map((entry) => entry.detail), ['overall.coverage.tiers.A.lines 60'], 'tier A lowered to the C number is red although C holds 60');
  assert.deepEqual(scan({ [file]: tiers(85, 75, 59) }).map((entry) => entry.detail), ['overall.coverage.tiers.C.lines 59']);
  assert.deepEqual(scan({ [file]: tiers(85, 75, 60, 40) }).map((entry) => entry.detail), ['overall.coverage.minPercent 40'], 'the per-file floor');
});

test('settings: the design truth requireCi false is allowed because the manifest lists it; requireCi true and a codecov that does not require CI are judged apart', () => {
  assert.deepEqual(scan({ '.starcistacks/application-stacks.yaml': 'release:\n  requireCi: false\n' }), []);
  const without = { ...TRUTHS, truths: TRUTHS.truths.filter((truth: Parsed) => truth.id !== 'require-ci-defaults-false') };
  assert.deepEqual(scan({ '.starcistacks/application-stacks.yaml': 'release:\n  requireCi: false\n' }, { truths: without }).map((entry) => entry.kind), ['setting']);
  assert.deepEqual(scan({ '.starcistacks/application-stacks.yaml': 'release:\n  requireCi: true\n' }), []);
});

test('exception files: one the manifest lists holds only the entries it allows, any other is red', () => {
  assert.deepEqual(scan({ 'modules/kernel/allowlist.yaml': 'export-used: []\nsonar-rules: []\n' }), []);
  assert.deepEqual(scan({ 'modules/kernel/approvals.yaml': 'approvals: []\n' }).map((entry) => entry.kind), ['exception-file']);
  const listed = withTruths({ id: 'x', cite: { rule: 'bypass-marker' }, says: 'x', allows: [{ exceptionFile: 'modules/kernel/approvals.yaml', maxEntries: 1 }] });
  assert.deepEqual(scan({ 'modules/kernel/approvals.yaml': 'approvals:\n  - one\n' }, { truths: listed }), []);
  assert.deepEqual(scan({ 'modules/kernel/approvals.yaml': 'approvals:\n  - one\n  - two\n' }, { truths: listed }).map((entry) => entry.kind), ['exception-file']);
});

test('exception files: in the product\'s own data and words the content says it, not the name', () => {
  const words = JSON.stringify({ approvals: [{ title: 'Two people approve', reason: 'Above the limit', path: '/approvals' }] });
  for (const file of ['fe/gallery/shared/parcel-approvals.json', 'fe/apps/web/src/modules/i18n/messages/en/exceptions.json', 'be/src/modules/domain/parcels/accepted.yaml',
    'gallery/shared/parcel-approvals.json', 'apps/web/src/modules/i18n/messages/en/exceptions.json', 'src/modules/domain/parcels/accepted.yaml'])
    assert.deepEqual(scan({ [file]: file.endsWith('.json') ? words : 'accepted:\n  - small parcels\n' }), [], file);
  const lists = [{ 'be/src/orders.service.ts': 2 }, ['HFS_SIZE_HARD_CAP'], [{ ruleId: 'no-console' }], [{ rule: 'starci-be/no-raw-sql' }], ['src/legacy/**'], [{ advisory: 'GHSA-aaaa-bbbb-cccc' }]];
  for (const list of lists) assert.deepEqual(scan({ 'fe/gallery/shared/parcel-approvals.json': JSON.stringify(list) }).map((entry) => entry.kind), ['exception-file'], JSON.stringify(list));
  assert.deepEqual(scan({ 'gallery/shared/parcel-approvals.json': JSON.stringify(lists[0]) }).map((entry) => entry.kind), ['exception-file'], 'a side read by itself');
  assert.deepEqual(scan({ 'be/src/known-issues.txt': 'BE_ERROR_HOME src/a.ts\n' }).map((entry) => entry.kind), ['exception-file']);
  assert.deepEqual(scan({ 'fe/gallery/shared/approvals.json': '{' }).map((entry) => entry.kind), ['exception-file'], 'what cannot be read is judged by its name');
  for (const file of ['approvals.json', 'fe/approvals.json', 'be/approvals.json', 'scripts/approvals.json']) assert.deepEqual(scan({ [file]: words }).map((entry) => entry.kind), ['exception-file'], file);
});

test('the audit exceptions of contexts/work/lane.md are a design truth: the manifest allows up to ten entries', () => {
  const entry = '- advisory: GHSA-fc5q-39xc-vjpf\n  package: picomatch\n  via: ["@nestjs/graphql"]\n  reason: no fix yet\n  approvedBy: owner\n  approvedAt: 2026-11-18T09:00:00+07:00\n  expires: 2026-12-01T09:00:00+07:00\n';
  assert.deepEqual(scan({ '.starcistacks/security/audit-exceptions.yaml': entry.repeat(2) }), []);
  assert.deepEqual(scan({ '.starcistacks/security/audit-exceptions.yaml': entry.repeat(11) }).map((each) => each.kind), ['exception-file']);
});

test('the app gate leaves the managed lists to the drift check and still judges markers, thresholds and exception files', () => {
  const tree = { 'codecov.yml': 'ignore:\n  - "x/**"\ncoverage:\n  status:\n    project:\n      default:\n        target: 40%\n' };
  assert.deepEqual(kinds(scan(tree, { lists: false })), ['threshold']);
});

test('codecov: the project ratchet (target auto) and the canon bars are not loosenings; auto on the patch or a target below the per-file floor is', () => {
  const codecov = (status: string) => ({ 'codecov.yml': `coverage:\n  status:\n${status}` });
  assert.deepEqual(scan(codecov('    project:\n      default:\n        target: auto\n        threshold: 0%\n    patch:\n      default:\n        target: 80%\n')), []);
  assert.deepEqual(scan(codecov('    patch:\n      default:\n        target: auto\n')).map((entry) => entry.detail), ['target 0']);
  assert.deepEqual(scan(codecov('    patch:\n      default:\n        target: 49%\n')).map((entry) => entry.detail), ['target 49']);
  assert.deepEqual(scan(codecov('    project:\n      default:\n        target: auto\n        threshold: 1%\n')).map((entry) => entry.detail), ['threshold 1'], 'a ratchet that allows a drop is no ratchet');
});

test('scope: only the vendored dependency copy and the declared fixture files are not read; every other tracked file is, whatever its folder or name', () => {
  const truths = readTruths(TRUTHS);
  assert.equal(inScope('engine/yaml.mjs', truths), false);
  assert.equal(inScope('packages/hfs/test/fixtures/loosening/forms.mjs', truths), false);
  assert.equal(inScope('packages/hfs/test/fixtures/loosening/extra.mjs', truths), true, 'a file added beside the fixtures is not exempt');
  for (const file of ['a/dist/b.js', 'be/src/modules/build/a.ts', 'x.generated.ts', 'x.min.js', 'packages/hfs/coverage/cli.mjs', 'node_modules/x/index.js']) assert.equal(inScope(file, truths), true, file);
  assert.equal(inScope('packages/hfs/src/other.spec.mjs', truths), true);
});

/** The tree of the pinned files of the real manifest, with the digests of those texts as the pins. */
const PINNED = ['knowledge/hfs/design-truths.yaml', 'packages/hfs/test/fixtures/loosening/forms.mjs', 'packages/hfs/test/fixtures/loosening/swallows.mjs', 'packages/hfs/test/fixtures/loosening/adversarial.mjs', 'engine/yaml.mjs'];
const pinnedTree = () => Object.fromEntries(PINNED.map((file) => [file, fs.readFileSync(new URL(file.startsWith('packages/hfs/') ? `../../../${file.slice('packages/hfs/'.length)}` : `../../${file}`, import.meta.url), 'utf8')]));
const pinsOf = (tree: Record<string, string>) => Object.fromEntries(Object.entries(tree).map(([file, text]) => [file, truthsDigest(text)]));
const pinKinds = (tree: Record<string, string>, pins: Record<string, string>) => stateFindings({ files: Object.keys(tree), read: (file) => tree[file] ?? null, truths: TRUTHS, pins }).filter((entry) => entry.kind === 'pin');

test('pins: design-truths.pins.yaml records the digest of the manifest, every fixture and the vendored copy as they stand', () => {
  const pins = readTruthsPins(parseYaml(fs.readFileSync(new URL('../../knowledge/hfs/design-truths.pins.yaml', import.meta.url), 'utf8')));
  assert.deepEqual(pinKinds(pinnedTree(), pins), []);
});

test('pins: the manifest, the fixtures and the vendored copy equal their recorded digests; any difference is red', () => {
  const tree = pinnedTree();
  const pins = pinsOf(tree);
  assert.deepEqual(pinKinds(tree, pins), []);
  const edited = { ...tree, 'knowledge/hfs/design-truths.yaml': `${tree['knowledge/hfs/design-truths.yaml']}# an extra line\n` };
  assert.deepEqual(pinKinds(edited, pins).map((entry) => entry.file), ['knowledge/hfs/design-truths.yaml']);
  assert.match(pinKinds(edited, pins)[0]?.detail as string, /record the new digest in knowledge\/hfs\/design-truths.pins.yaml/);
  const weakened = { ...tree, 'packages/hfs/test/fixtures/loosening/adversarial.mjs': 'export const ADVERSARIAL = [];\nexport const SAFE = [];\n' };
  assert.deepEqual(pinKinds(weakened, pins).map((entry) => entry.file), ['packages/hfs/test/fixtures/loosening/adversarial.mjs']);
  assert.deepEqual(pinKinds({ ...tree, 'engine/yaml.mjs': `${tree['engine/yaml.mjs']}\nexport const injected = 1;\n` }, pins).map((entry) => entry.file), ['engine/yaml.mjs']);
});

test('pins: a declared file with no pin, a pinned file that is missing, and no pins at all are red', () => {
  const tree = pinnedTree();
  const pins = pinsOf(tree);
  const { 'engine/yaml.mjs': dropped, ...fewer } = pins;
  assert.ok(dropped);
  assert.deepEqual(pinKinds(tree, fewer).map((entry) => entry.file), ['engine/yaml.mjs']);
  const { 'engine/yaml.mjs': gone, ...without } = tree;
  assert.ok(gone);
  assert.deepEqual(pinKinds(without, pins).map((entry) => entry.detail), ['a pinned file is missing']);
  assert.equal(pinKinds(tree, {}).length, PINNED.length, 'with no pins recorded every declared file is unpinned');
});

test('pins: a manifest that adds an exception turns the check red until the new digest is recorded', () => {
  const tree = pinnedTree();
  const pins = pinsOf(tree);
  const text = (tree['knowledge/hfs/design-truths.yaml'] as string).replace('  - id: skip-lib-check-skips-third-party-declarations', "  - id: lane-exception\n    cite: {rule: R236}\n    says: A lane added this entry on its own say-so.\n    allows:\n      - {list: path-ignores, file: '**', entries: [src/hard]}\n  - id: skip-lib-check-skips-third-party-declarations");
  assert.notEqual(text, tree['knowledge/hfs/design-truths.yaml']);
  const lane = { ...tree, 'knowledge/hfs/design-truths.yaml': text };
  assert.equal(pinKinds(lane, pins).length, 1, 'the edited manifest differs from the pinned digest');
  assert.deepEqual(pinKinds(lane, { ...pins, 'knowledge/hfs/design-truths.yaml': truthsDigest(text) }), [], 'the new digest is recorded');
});

test('citations: a truth, a group, a budget pin or the gate limits that cites anything but a rule, or nothing, is a malformed manifest', () => {
  const bySource = { ...TRUTHS, truths: [{ id: 'x', cite: { source: 'a lane says so' }, says: 'x', allows: [{ setting: 'requireCi', value: false }] }] };
  assert.deepEqual(kinds(scan({}, { truths: bySource })), ['truths']);
  const group = { ...TRUTHS, outsideTheGates: [{ id: 'g', cite: { decision: 'design-truths-confirmed' }, entries: ['x'] }] };
  assert.deepEqual(kinds(scan({}, { truths: group })), ['truths']);
  const ruled = { ...TRUTHS, outsideTheGates: [{ id: 'g', cite: { rule: 'bypass-marker' }, entries: ['x'] }] };
  assert.deepEqual(scan({}, { truths: ruled }), [], 'a group citing a rule is well-formed');
  const notAnId = { ...TRUTHS, outsideTheGates: [{ id: 'g', cite: { rule: 'design-truths-confirmed' }, entries: ['x'] }] };
  assert.deepEqual(kinds(scan({}, { truths: notAnId })), ['truths']);
  const limits = { ...TRUTHS, gateLimits: { ...TRUTHS.gateLimits, cite: undefined } };
  assert.deepEqual(kinds(scan({}, { truths: limits })), ['truths']);
});

test('allowances are bound to files: an entry listed for one file does not hold for another, and an allowance without a file is malformed', () => {
  assert.deepEqual(scan({ 'packages/grammar/tsconfig.build.json': '{"exclude": ["src/stories/**"]}' }), []);
  assert.deepEqual(kinds(scan({ 'be/tsconfig.json': '{"exclude": ["src/stories/**"]}' })), ['list-extra']);
  assert.deepEqual(scan({ 'be/tsconfig.json': '{"exclude": ["src/tests", "**/*.spec.ts"]}' }), []);
  assert.deepEqual(kinds(scan({ 'be/eslint.config.mjs': 'export default [{ ignores: ["**/*.spec.ts"] }];' })), ['list-extra']);
  const unbound = withTruths({ id: 'x', cite: { rule: 'bypass-marker' }, says: 'x', allows: [{ list: 'path-ignores', entries: ['src/hard'] }] });
  assert.deepEqual(kinds(scan({}, { truths: unbound })), ['truths']);
});

test('rooted output folders hold at the root only; build output holds at any depth', () => {
  assert.deepEqual(scan({ '.prettierignore': 'contracts/\nreports/\n' }), []);
  assert.deepEqual(kinds(scan({ '.prettierignore': '**/contracts/**\n' })), ['list-extra']);
  assert.deepEqual(scan({ '.prettierignore': '**/dist/**\n**/node_modules/**\n' }), []);
  assert.deepEqual(scan({ 'codecov.yml': 'ignore:\n  - "**/dist/**"\n' }), []);
});

test('the lexer reads a line break the way JavaScript does and a regular expression after a condition', () => {
  const afterBreak = lexSource(`const a = 1;\r// first\nconst b = 2;`);
  assert.deepEqual(afterBreak.comments.map((entry) => [entry.line, entry.text.trim()]), [[2, 'first']]);
  const afterHead = lexSource("if (ok) /'/.test(s); // note");
  assert.deepEqual(afterHead.comments.map((entry) => entry.text.trim()), ['note']);
  const division = lexSource("const half = (a) / 2; // note\nconst c = 'x';");
  assert.deepEqual(division.comments.map((entry) => entry.text.trim()), ['note']);
  assert.deepEqual(lexSource("<p>Don't {/* x */}</p>").comments.map((entry) => entry.text.trim()), ['x'], 'an apostrophe with no closing quote on its line is no string');
});

test('the manifest: its digest changes with the text and not with line endings, and a malformed truth is reported', () => {
  assert.equal(truthsDigest(TRUTHS_TEXT), truthsDigest(TRUTHS_TEXT.replaceAll('\n', '\r\n')));
  assert.notEqual(truthsDigest(TRUTHS_TEXT), truthsDigest(`${TRUTHS_TEXT}# changed\n`));
  assert.match(truthsDigest('x'), /^[0-9a-f]{64}$/);
  const anonymous = withTruths({ id: 'no-cite', says: 'x', allows: [{ setting: 'requireCi', value: false }] });
  assert.deepEqual(kinds(scan({}, { truths: anonymous })), ['truths']);
  assert.deepEqual(kinds(scan({}, { truths: { ...TRUTHS, schema: 'wrong' } })), ['truths']);
  assert.deepEqual(scan({}), [], 'the real manifest is well-formed');
});

test('every truth of the manifest names its cite, a sentence and what it allows', () => {
  for (const truth of TRUTHS.truths) {
    assert.ok(Object.keys(truth.cite).length > 0 && truth.says.length > 20 && truth.allows.length > 0, truth.id);
  }
  for (const group of TRUTHS.outsideTheGates) assert.ok(Object.keys(group.cite).length > 0 && group.entries.length > 0, group.id);
});

const SLOTS_TEXT = fs.readFileSync(new URL('../../knowledge/hfs/slots.json', import.meta.url), 'utf8');
const RUNTIME_SLOTS = 'knowledge/hfs/runtime-slots.yaml';
const runtimeSlots = (soft: number) => `ruleParams:\n  runtime:\n    fileLines: {soft: ${soft}, hardGrowth: true}\n`;
const SLOTS = 'knowledge/hfs/slots.json';

/** The details of the budget findings of the slot manifest `text` at `file`. */
const budgetsOf = (file: string, text: string) => scan({ [file]: text }).filter((entry) => entry.kind === 'budget').map((entry) => entry.detail);
/** The bundled manifest after `change`, as the text of the file. */
const changed = (change: (manifest: Parsed) => void): string => {
  const manifest = JSON.parse(SLOTS_TEXT);
  change(manifest);
  return JSON.stringify(manifest);
};
const common = (manifest: Parsed) => manifest.ruleParams.common;
/** The first slot whose budget is `budget`. */
const budgeted = (manifest: Parsed, budget: Record<string, number>) => manifest.slots.find((slot: Parsed) => JSON.stringify(slot.budget) === JSON.stringify(budget));

test('budgets: the slot manifests of the canon equal their pins', () => {
  assert.equal(common(JSON.parse(SLOTS_TEXT)).fileLines.soft, 2000, 'the file line budget of the canon is 2000');
  assert.deepEqual(budgetsOf(SLOTS, SLOTS_TEXT), []);
  assert.deepEqual(budgetsOf(RUNTIME_SLOTS, runtimeSlots(2000)), []);
});

test('budgets: a ceiling raised, a floor lowered, a slot budget raised or removed, and a hardGrowth turned off are red', () => {
  assert.deepEqual(budgetsOf(SLOTS, changed((m) => { common(m).fileLines.soft = 2001; })), ['fileLines.soft 2001, the ceiling is 2000']);
  assert.deepEqual(budgetsOf(SLOTS, changed((m) => { common(m).functionLines = 120; })), ['functionLines 120, the ceiling is 80']);
  assert.deepEqual(budgetsOf(SLOTS, changed((m) => { common(m).duplicateBlock.tokens = 30; })), ['duplicateBlock.tokens 30, the floor is 60']);
  assert.deepEqual(budgetsOf(SLOTS, changed((m) => { common(m).fileLines.hardGrowth = false; })), ['fileLines.hardGrowth false, the canon says true']);
  assert.ok(budgetsOf(SLOTS, changed((m) => { budgeted(m, { 'component.tsx': 300, 'index.tsx': 200, dataHooks: 6, useState: 6 }).budget['component.tsx'] = 900; })).some((detail) => detail.includes('component.tsx 900')));
  assert.ok(budgetsOf(SLOTS, changed((m) => { budgeted(m, { file: 400 }).budget = {}; })).some((detail) => detail.includes('missing')));
  assert.deepEqual(budgetsOf(SLOTS, changed((m) => { delete common(m).featureFiles; })), ['featureFiles missing, the ceiling is 250']);
  assert.deepEqual(budgetsOf(RUNTIME_SLOTS, runtimeSlots(2400)), ['fileLines.soft 2400, the ceiling is 2000']);
  assert.deepEqual(budgetsOf(SLOTS, '{{'), ['the file is not readable YAML, so its budgets cannot be judged']);
});

test('budgets: a tightened budget is no loosening', () => {
  assert.deepEqual(budgetsOf(SLOTS, changed((m) => { common(m).functionLines = 60; })), []);
  assert.deepEqual(budgetsOf(SLOTS, changed((m) => { common(m).fileLines.soft = 500; })), []);
  assert.deepEqual(budgetsOf(RUNTIME_SLOTS, runtimeSlots(500)), []);
});

test('skipLibCheck is a design truth of the canon base tsconfig and of no other file', () => {
  const allowed = TRUTHS.truths.flatMap((truth: Parsed) => truth.allows).filter((allow: Parsed) => allow.compilerOption === 'skipLibCheck');
  assert.deepEqual(allowed.map((allow: Parsed) => allow.files), [['packages/tsconfig/base.json']]);
  const base = '{"compilerOptions": {"skipLibCheck": true}}';
  assert.deepEqual(scan({ 'packages/tsconfig/base.json': base }), []);
  assert.deepEqual(kinds(scan({ 'packages/tsconfig/next.json': base })), ['strictness']);
  assert.deepEqual(kinds(scan({ 'packages/tsconfig/base.json': '{"compilerOptions": {"skipLibCheck": true, "strict": false}}' })), ['strictness']);
});

test('a budget pin without a cite is a malformed manifest', () => {
  const uncited = { ...TRUTHS, budgets: [{ file: SLOTS }] };
  assert.deepEqual(kinds(scan({}, { truths: uncited })), ['truths']);
});

test('lex: strings, templates with nested expressions, regular expressions and comments are told apart, and lines stay right', () => {
  const text = "const a = 'x // y';\nconst b = `t ${ f('}') + `n${1}` } u`;\nconst c = /[/']+/g; // tail\n/* block\n line */\nconst d = 4 / 2;\n";
  const lexed = lexSource(text);
  assert.deepEqual(lexed.comments.map((entry) => [entry.line, entry.text.trim()]), [[3, 'tail'], [4, 'block'], [5, 'line']]);
  assert.ok(lexed.strings.some((entry) => entry.text === 'x // y' && entry.line === 1));
  assert.ok(lexed.strings.some((entry) => entry.text === '}'));
  assert.equal(lexed.code.length, text.length);
  assert.ok(lexed.code.split('\n')[5]?.includes('4 / 2'), 'a division is not a regular expression');
  assert.ok(!lexed.code.includes('tail') && !lexed.code.includes("'+"));
});

const HOOK_INPUT = 'modules/core/hook-input.yaml';
const HOOK_INPUT_TEXT = fs.readFileSync(new URL(`../../${HOOK_INPUT}`, import.meta.url), 'utf8');

test('budgets: the hook input limits equal their pins, and a raised byte bound or deadline, a shortened input window or a removed limit is red', () => {
  assert.deepEqual(budgetsOf(HOOK_INPUT, HOOK_INPUT_TEXT), []);
  assert.deepEqual(budgetsOf(HOOK_INPUT, HOOK_INPUT_TEXT.replace('maxBytes: 1048576', 'maxBytes: 2097152')), ['maxBytes 2097152, the ceiling is 1048576']);
  assert.deepEqual(budgetsOf(HOOK_INPUT, HOOK_INPUT_TEXT.replace('verdictTimeoutMs: 20000', 'verdictTimeoutMs: 60000')), ['verdictTimeoutMs 60000, the ceiling is 20000']);
  assert.deepEqual(budgetsOf(HOOK_INPUT, HOOK_INPUT_TEXT.replace('minInputWindowMs: 5000', 'minInputWindowMs: 100')), ['minInputWindowMs 100, the floor is 5000']);
  assert.deepEqual(budgetsOf(HOOK_INPUT, HOOK_INPUT_TEXT.replace(/teardownTimeoutMs: 1000\r?\n/, '')), ['teardownTimeoutMs missing, the ceiling is 1000']);
});

test('a citation names a catalog rule or a truth file', () => {
  const problems = (rule: string) => readTruths({ ...TRUTHS, gateLimits: { ...TRUTHS.gateLimits, cite: { rule } } }).problems;
  assert.deepEqual(problems('bypass-marker'), []);
  for (const truth of TRUTHS.truths) assert.deepEqual(problems(truth.cite.rule), [], truth.id);
  for (const rule of ['R999', 'unknown-rule']) assert.ok(problems(rule).some((problem) => problem.includes('gateLimits')));
});

test('a caller that judges the bypass markers itself is given every other loosening and none of them', () => {
  const form = FORBIDDEN.find(({ kind }) => kind === 'bypass') as (typeof FORBIDDEN)[number], other = FORBIDDEN.find(({ kind }) => kind !== 'bypass') as (typeof FORBIDDEN)[number];
  const tree: Record<string, string> = { [form.file]: form.text, [`other/${other.file}`]: other.text, [other.file]: other.text };
  const judged = (markers: boolean) => stateFindings({ files: Object.keys(tree), read: (file) => tree[file] ?? null, truths: TRUTHS, canon: {}, markers });
  assert.ok(judged(true).some(({ kind }) => kind === 'bypass'));
  assert.deepEqual(judged(false).map(findingLine), judged(true).filter(({ kind }) => kind !== 'bypass').map(findingLine));
});
