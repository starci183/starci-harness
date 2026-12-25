// What a gallery record may say beside its parts and shapes (contexts/media/shape/record.yaml): the thinking written before the code, what every record says of it (what it is for, what draws each part and why), what a reviewer writes of a round, and what stays of the rounds before. Nothing compares a record with its code.
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { galleryParams } from '../runtime/scripts/hfs/gallery.mjs';
import { shapeFindings } from '../runtime/scripts/hfs/rules/gallery-shapes.mjs';
import { recordOf, recordProblems, reviewState } from '../runtime/scripts/hfs/shape-yaml.mjs';
import { shapeMain } from '../uiaudit/shape-cli.mjs';

const BLOCK = 'fe/apps/web/src/components/blocks/Use';
const FILE = 'gallery/shapes/blocks/Use/shape.yaml';
const YAML = `schema: 2
kind: block
title: Xài
area: harness
source: ${BLOCK}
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
  'gallery/shapes/blocks/Use/main.1440.png': 'a',
  'gallery/shapes/blocks/Use/main.390.png': 'b',
};
const MODELS = ['--builder', 'claude-sonnet-5-6', '--reviewer', 'claude-opus-5-6'];

function repo(t: TestContext, files: Record<string, string> = {}): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-record-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const [file, body] of Object.entries({ ...APP, ...files })) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), body);
  }
  return root;
}
const run = (root: string, ...argv: string[]): { code: number; out: string; err: string } => {
  let [out, err] = ['', ''];
  const code = shapeMain(argv, { cwd: root, stdout: (text) => { out += text; }, stderr: (text) => { err += text; } });
  return { code, out, err };
};
const problems = (yaml: string): string => recordProblems(recordOf(yaml) as Record<string, unknown>, 'block', { exists: () => true, data: () => true }).join('; ');

test('every record says what it is for, and every drawn part what draws it and why that one', () => {
  const tool = 'component: Select, pick: "select.choose.role:words"';
  const said = (more: string): string => problems(YAML.replace(tool, more));
  assert.equal(problems(YAML), '');
  assert.equal(said('component: Select, pick: ["select.choose.role:words", "button.choose.variant:border"]'), '', 'a part of several pieces');
  assert.match(problems(YAML.replace('purpose: Chọn công cụ trước khi chạy.\n', '')), /needs purpose.*contexts\/media\/shape\/record\.yaml/u);
  assert.match(problems(YAML.replace('purpose: Chọn công cụ trước khi chạy.', 'purpose: [a]')), /needs purpose/u);
  assert.match(said('pick: "select.choose.role:words"'), /parts\.tool has no component.*contexts\/media\/shape\/parts\.yaml/u);
  assert.match(said('component: [Select, Button], pick: "select.choose.role:words"'), /parts\.tool\.component is a list: .*one name.*carries its decision.*`pick`.*parts\.yaml/u, 'the one that carries the decision');
  assert.match(said('component: Select'), /parts\.tool has no pick.*tabs\.choose\.level:region.*`pick: none`.*`why`.*contexts\/ui\/think\/cite-choice\.yaml/u);
  for (const pick of ['hai phím có logo', '[a.b:c]', '[]', '[none]', '["select.choose.role:words", 3]', '"contexts/ui/pick/choose/select.choose.role:words"']) assert.match(said(`component: Select, pick: ${pick}`), /parts\.tool\.pick is not/u, pick);
  assert.match(said('component: Select, pick: none'), /parts\.tool\.pick is none with no `why`/u);
  assert.equal(said('component: Select, pick: none, why: Hai phím có logo'), '');
});

test('a part that is not drawn here needs neither', () => {
  const gone = YAML.replace('parts:\n', 'parts:\n  old: {title: Cũ, place: omitted, why: Không ai cần}\n  elsewhere: {title: Nơi khác, place: page, to: /x}\n');
  assert.equal(problems(gone), '');
});

/** A whole record as its author writes it before the code: `source` is not there yet. */
const PLANNED = `schema: 2
kind: page
title: Opening hours
area: branch
source: fe/apps/app/src/app/branch/hours/page.tsx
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
const HOURS = 'gallery/shapes/pages/BranchHours';

test('a record written before its code is valid and planned; once it has a picture or a review, its code must be there', (t) => {
  const invalid = (root: string): string => shapeFindings(root, galleryParams()).filter(({ code }) => code === 'HFS_APP_GALLERY_SHAPE_INVALID').map(({ message }) => message).join();
  const root = repo(t, { [`${HOURS}/shape.yaml`]: PLANNED.replace('at: /branch', 'with: [fe/apps/app/src/components/blocks/Week]\nat: /branch') });
  assert.equal(invalid(root), '');
  const all = run(root, 'review', '--all', '--out', 'briefs', ...MODELS);
  assert.deepEqual([all.code, /1 brief\(s\).*0 not ready, 1 planned/u.test(all.out)], [0, true], all.out);
  fs.writeFileSync(path.join(root, HOURS, 'quiet.390.png'), 'x');
  assert.match(invalid(root), /page\.tsx does not exist.*Week, which does not exist/u, 'a picture of code that is gone');
  const review = 'review: {builder: a, reviewer: b, rounds: [{n: 1, at: "2026-12-23T00:00:00.000Z", shots: {}, findings: []}]}';
  assert.match(invalid(repo(t, { [`${HOURS}/shape.yaml`]: PLANNED.replace('review: null', review) })), /page\.tsx does not exist/u);
  const built = repo(t, { [`${HOURS}/shape.yaml`]: PLANNED, 'fe/apps/app/src/app/branch/hours/page.tsx': '' });
  assert.equal(invalid(built), '');
  assert.doesNotMatch(run(built, 'review', '--all', '--out', 'briefs', ...MODELS).out, /planned/u);
});

test('the rest of the thinking stays optional and is read by people: a value of another type breaks no record', () => {
  const page = (from: string, to: string): string => { assert.ok(PLANNED.includes(from), from); return recordProblems(recordOf(PLANNED.replace(from, to)) as Record<string, unknown>, 'page', { exists: () => true, data: () => true }).join('; '); };
  assert.equal(page('leads: holiday }', 'leads: gone }'), '');
  assert.equal(page('not: { Alert: "nothing broke; one thing waits for an answer" }', 'not: soon'), '');
  assert.equal(page('questions: ["Are we open now, and until when?", "Is the next holiday right?"]\n', ''), '');
  assert.match(page('leads: holiday }', 'lead: holiday }'), /unknown keys lead/u, 'a typo is still named');
});

test('a record written before its code is held to the same', () => {
  const page = (yaml: string): string => recordProblems(recordOf(yaml) as Record<string, unknown>, 'page', { exists: () => false, data: () => true }, false).join('; ');
  assert.equal(page(PLANNED), '');
  assert.match(page(PLANNED.replace(/^purpose: .*\n/mu, '')), /needs purpose/u);
  assert.match(page(PLANNED.replace('    component: Dialog\n', '')), /parts\.holiday has no component/u);
});

test('a pick is never held beside the code: the brief suggests nothing', (t) => {
  const root = repo(t, { [FILE]: YAML.replace('{title: Công cụ}', '{title: Công cụ, pick: "select.choose.role:words"}') });
  const brief = run(root, 'review', 'blocks/Use', ...MODELS);
  assert.equal(brief.code, 0, brief.err);
  assert.doesNotMatch(brief.out, /Picked and drawn|suggested/u);
});

test('a proposal for a law stays in the review from round to round with its picture', (t) => {
  const with_ = (proposals: string): string => YAML.replace('review: null', `review: {builder: a, reviewer: b, proposals: ${proposals}, rounds: [{n: 1, at: "2026-12-23T00:00:00.000Z", shots: {}, findings: []}]}`);
  const root = repo(t, { [FILE]: with_('[{picture: main.390, says: Hai hàng nút sát nhau trông nặng}]') });
  assert.equal(run(root, 'review', 'blocks/Use').code, 0);
  assert.match(fs.readFileSync(path.join(root, FILE), 'utf8'), /proposals:\s+- picture: main\.390\s+says: Hai hàng nút sát nhau trông nặng/u);
  assert.match(run(repo(t, { [FILE]: with_('[{says: x}]') }), 'review', 'blocks/Use').err, /review\.proposals is not a list/u);
});

const THINK = 'think: {saw: a, job: b, beauty: c, better: d}';
const round = (n: number, more: string): string => `{n: ${String(n)}, at: "2026-12-2${String(n)}T00:00:00.000Z", shots: {}, ${more}}`;
const reviewed = (...rounds: string[]): string => YAML.replace('review: null', `review: {builder: a, reviewer: b, rounds: [${rounds.join(', ')}]}`);
const state = (yaml: string): string => { const { state: is, detail } = reviewState(recordOf(yaml) as Record<string, unknown>, {}); return `${is}: ${detail}`; };

test('a half-written round waits and is never an error; a value it does not know is not written', () => {
  for (const [more, detail] of [
    ['think: {saw: a, job: b, beauty: null, better: null}, findings: [], verdict: null', 'beauty, better, verdict'],
    ['think: {saw: 3, job: b, beauty: c, better: d}, findings: [{shape: main}], verdict: fine', 'saw, verdict'],
    ['think: soon', 'saw, job, beauty, better, findings, verdict'],
  ] as const) {
    assert.equal(problems(reviewed(round(1, more))), '', more);
    assert.equal(state(reviewed(round(1, more))), `waiting: round 1 waits for ${detail}`);
  }
  assert.match(problems(reviewed(round(1, `${THINK}, findings: [{shape: main}], verdict: fix`))), /needs shape and says/u, 'a finished round is judged');
});

test('a finding needs no law and may lie in the sample; the last word is the reviewer\'s, and an open finding wins over it', () => {
  const finding = (verdict: string): string => `{shape: main, weight: high, says: x, fix: y, root: sample, verdict: ${verdict}}`;
  const one = (last: string, verdict: string): string => reviewed(round(1, `${THINK}, findings: [${finding(last)}], verdict: ${verdict}`));
  assert.equal(problems(one('open', 'fix')), '');
  assert.equal(state(one('open', 'pass')), 'open: round 1: 1 open');
  assert.equal(state(one('open', 'owner')), 'needs-owner: round 1 asks the owner');
  assert.equal(state(one('fixed', 'fix')), 'waiting: round 1 is answered: look again');
  assert.match(state(one('fixed', 'pass')), /^stale: round 1 never judged main\.1440/u);
});

test('a review from before the audit starts again at round 1, whatever it left open, and keeps each finding as a line', (t) => {
  const old = (n: number, findings: string): string => round(n, `findings: ${findings}`);
  const yaml = reviewed(old(1, '[{shape: main, law: contexts/ui/structure/fold/part-place.yaml, says: Hai nút, verdict: kept, why: cần cả hai}]'), old(2, '[]'), old(3, '[]'), old(4, '[{shape: main, law: contexts/ui/words/business-first.yaml, says: Chữ dài, verdict: open}]'));
  assert.equal(problems(yaml), '');
  assert.equal(state(reviewed(old(1, '[]'))), 'stale: reviewed before an audit wrote what it saw');
  const root = repo(t, { [FILE]: yaml });
  const all = run(root, 'review', '--all', '--out', 'briefs');
  assert.equal(all.code, 0, all.out);
  const text = fs.readFileSync(path.join(root, FILE), 'utf8');
  const review = recordOf(text)?.['review'] as { builder: string; rounds: { n: number }[]; earlier: string[] };
  assert.equal(problems(text), '');
  assert.deepEqual([review.builder, review.rounds.map(({ n }) => n)], ['a', [1]]);
  assert.deepEqual(review.earlier, ['2026-12-21 round 1, main [contexts/ui/structure/fold/part-place.yaml]: Hai nút (kept, cần cả hai)', '2026-12-24 round 4, main [contexts/ui/words/business-first.yaml]: Chữ dài (open)']);
  assert.doesNotMatch(fs.readFileSync(path.join(root, 'briefs/blocks.Use.md'), 'utf8'), /Hai nút|Chữ dài/u, 'the reviewer looks before it reads what others found');
  assert.equal(run(root, 'review', 'blocks/Use').code, 0);
  assert.equal((recordOf(fs.readFileSync(path.join(root, FILE), 'utf8'))?.['review'] as { earlier: string[] }).earlier.length, 2, 'a second call adds nothing');
});
