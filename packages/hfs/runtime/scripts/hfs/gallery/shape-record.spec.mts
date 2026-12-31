// What a shape record may say beside its parts and shapes (contexts/app/brand.md): the thinking written before the code, what every record says of it (what it is
// for, what draws each part and why), and the form of the one look at it. Nothing compares a record with its code.
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { galleryParams } from './gallery.mjs';
import { shapeFindings } from '../rules/gallery/gallery-shapes.mjs';
import { recordOf, recordProblems } from './shape-yaml.mjs';

const BLOCK = 'fe/apps/web/src/components/blocks/Use';
const FILE = `${BLOCK}/shape.yaml`;
const YAML = `title: Xài
area: harness
at: /use
purpose: Chọn công cụ trước khi chạy.
parts:
  tool: {title: Công cụ, component: Select, pick: "select.choose.role:words"}
  intro: {title: Lời dẫn, component: Text, pick: none, why: Không dòng nào nói về một câu dẫn}
shapes:
  main: {title: Đủ, has: [tool, intro], loading: false}
considered: []
review: null
`;
const APP: Record<string, string> = {
  'hfs.json': JSON.stringify({ hfs: 3, kind: 'app', project: 'record-proof', sides: { fe: { apps: [{ name: 'web', kind: 'next' }], grammar: 'core' } } }),
  [`${BLOCK}/index.tsx`]: 'import { Select } from "@starci/grammar/core"\nexport const Use = () => <Select label="Tool" options={[{ id: "a", label: "A" }, { id: "b", label: "B" }]} value="a" />\n',
  [FILE]: YAML,
};
const ANY = { exists: () => true, shared: () => ({ value: {} }) };

function repo(t: TestContext, files: Record<string, string> = {}): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-record-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const [file, body] of Object.entries({ ...APP, ...files })) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), body);
  }
  return root;
}
const problems = (yaml: string): string => recordProblems(recordOf(yaml) as Record<string, unknown>, 'block', ANY).join('; ');

test('every record says what it is for, and every drawn part what draws it', () => {
  const tool = 'component: Select, pick: "select.choose.role:words"';
  const said = (more: string): string => problems(YAML.replace(tool, more));
  assert.equal(problems(YAML), '');
  assert.equal(said('component: Select'), '', 'a part names its component alone');
  assert.equal(said('component: Select, pick: hai phím có logo'), '', 'an old pick is read by nothing');
  assert.match(problems(YAML.replace('purpose: Chọn công cụ trước khi chạy.\n', '')), /needs purpose.*contexts\/app\/brand\.md/u);
  assert.match(problems(YAML.replace('purpose: Chọn công cụ trước khi chạy.', 'purpose: [a]')), /purpose is not a text/u);
  assert.match(said('why: chưa biết'), /parts\.tool has no component.*contexts\/app\/brand\.md/u);
  assert.match(said('component: [Select, Button]'), /parts\.tool\.component is a list: .*one name.*carries its decision.*contexts\/app\/brand\.md/u, 'the one that carries the decision');
});

test('a part that is not drawn here needs neither', () => {
  const gone = YAML.replace('parts:\n', 'parts:\n  old: {title: Cũ, place: omitted, why: Không ai cần}\n  elsewhere: {title: Nơi khác, place: page, to: /x}\n');
  assert.equal(problems(gone), '');
});

/** A whole record as its author writes it before the code. */
const PLANNED = `title: Opening hours
area: branch
at: /branch/hours
purpose: The branch manager, a phone in hand between two customers, opens this twice a month when a holiday is near, sets what is missing and goes back to the counter.
questions: ["Are we open now, and until when?", "Is the next holiday right?"]
parts:
  now:
    title: Open until 21:00
    place: open
    component: Section
    pick: data-views.choose.view:figures
    why: The question they came with, on most visits the only one
  holiday:
    title: 1 January has no hours yet
    place: open
    urgent: true
    actions: [Set the hours]
    component: Dialog
    pick: ["list-table.choose.role:list", "button.choose.role:text", "dialog-drawer.choose.role:short"]
    not: { Alert: "nothing broke; one thing waits for an answer" }
    why: Customers would stand before a closed door. The notice to them is written while setting the hours, so it is no part of its own
  week:
    title: Every week
    place: setting
    answer: "Mon to Fri 8:00-21:00, weekend 9:00-22:00"
    actions: [Change]
    component: Section
    pick: list-table.choose.role:list
    not: { DataTable: "seven days in two patterns are two lines, there is nothing to compare" }
    why: Changed twice a year, read in passing
  history:
    title: Who changed it
    place: omitted
    why: Nobody comes for it; the last change is a quiet line under the week
shapes:
  quiet: { title: Nothing is missing, has: [now, week], leads: now, loading: true }
  holiday-near: { title: A holiday has no hours, has: [now, holiday, week], leads: holiday }
considered:
  - { option: "Four cards: the week, the special days, the notice, the changes", chosen: false, why: "Four boxes of one weight, and seven rows to read to learn whether the shop is open" }
  - { option: "One line that answers, then only what is missing", chosen: true, why: "Most visits end at the first line" }
review: null
`;
const HOURS = 'fe/apps/app/src/features/pages/BranchHoursPage';
const invalid = (root: string): string => shapeFindings(root, galleryParams()).filter(({ code }) => code === 'HFS_APP_GALLERY_SHAPE_INVALID').map(({ message }) => message).join();
const looked = (more: string): string => `review: {by: claude-sonnet-5-6, at: "2026-12-30T03:00:00.000Z", ${more}}`;
const reviewed = (more: string): string => YAML.replace('review: null', looked(more));

test('a record written before its code is valid; once it was looked at, what it names must be there', (t) => {
  const planned = PLANNED.replace('at: /branch', 'with: [fe/apps/app/src/components/blocks/Week]\nat: /branch');
  const root = repo(t, { [`${HOURS}/shape.yaml`]: planned });
  assert.equal(invalid(root), '');
  const seen = planned.replace('review: null', looked('seen: [quiet, holiday-near], findings: []'));
  assert.match(invalid(repo(t, { [`${HOURS}/shape.yaml`]: seen })), /with names fe\/apps\/app\/src\/components\/blocks\/Week, which does not exist/u);
});

test('the rest of the thinking stays optional and is read by people', () => {
  const page = (from: string, to: string): string => { assert.ok(PLANNED.includes(from), from); return recordProblems(recordOf(PLANNED.replace(from, to)) as Record<string, unknown>, 'page', ANY).join('; '); };
  assert.equal(page('leads: holiday }', 'leads: gone }'), '');
  assert.equal(page('not: { Alert: "nothing broke; one thing waits for an answer" }', 'not: soon'), '');
  assert.equal(page('questions: ["Are we open now, and until when?", "Is the next holiday right?"]\n', ''), '');
  assert.match(page('questions: ["Are we open now, and until when?", "Is the next holiday right?"]', 'questions: [a, b, c, d]'), /questions holds more than 3/u);
  assert.match(page('leads: holiday }', 'lead: holiday }'), /unknown key `lead`/u, 'a typo is still named');
});

test('a record written before its code is held to the same', () => {
  const page = (yaml: string): string => recordProblems(recordOf(yaml) as Record<string, unknown>, 'page', { exists: () => false, shared: () => null }, true).join('; ');
  assert.equal(page(PLANNED), '');
  assert.match(page(PLANNED.replace(/^purpose: .*\n/mu, '')), /needs purpose/u);
  assert.match(page(PLANNED.replace('    component: Dialog\n', '')), /parts\.holiday has no component/u);
});

test('the review is one flat block: who looked, when, the shapes seen and what was found', () => {
  assert.equal(problems(reviewed('seen: [main], findings: []')), '');
  assert.equal(problems(reviewed('seen: [main], findings: [{shape: main, says: x, fix: y, root: sample, law: contexts/ui/screen.md, verdict: open}], ask: Which of the two?')), '');
  for (const [more, said] of [
    ['seen: [main]', /review needs findings/u], ['findings: []', /review needs seen/u], ['seen: [main], findings: [], rounds: []', /review has an unknown key `rounds`/u],
    ['seen: [main], findings: [], builder: a', /unknown key `builder`/u], ['seen: [main], findings: [{shape: main, verdict: open}]', /review\.findings\[0\] needs says/u],
    ['seen: [main], findings: [{shape: main, says: x, verdict: done}]', /verdict is "done": write one of open, fixed, kept/u],
    ['seen: [main], findings: [{shape: main, says: x, verdict: kept}]', /is kept with no why/u],
    ['seen: [main], findings: [{shape: gone, says: x, verdict: open}]', /shape is gone, which the record does not have/u],
  ] as const) assert.match(problems(reviewed(more)), said, more);
  assert.equal(problems(reviewed('seen: [main], findings: [{shape: gone, says: x, verdict: fixed}]')), '', 'a mend may take the shape away');
  assert.match(problems(YAML.replace('review: null', 'review: {by: a, at: yesterday, seen: [main], findings: []}')), /review\.at is not an ISO timestamp/u);
});
