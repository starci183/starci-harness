// What a shape record may say beside its parts and shapes (contexts/media/shape/record.yaml): the thinking written before the code, what every record says of it (what it is
// for, what draws each part and why), and the one look at it (contexts/media/shape/review.yaml) with the command that hands it out. Nothing compares a record with its code.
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
const MODEL = ['--by', 'claude-sonnet-5-6'];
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
const run = (root: string, ...argv: string[]): { code: number; out: string; err: string } => {
  let [out, err] = ['', ''];
  const code = shapeMain(argv, { cwd: root, stdout: (text) => { out += text; }, stderr: (text) => { err += text; } });
  return { code, out, err };
};
const problems = (yaml: string): string => recordProblems(recordOf(yaml) as Record<string, unknown>, 'block', ANY).join('; ');

test('every record says what it is for, and every drawn part what draws it and why that one', () => {
  const tool = 'component: Select, pick: "select.choose.role:words"';
  const said = (more: string): string => problems(YAML.replace(tool, more));
  assert.equal(problems(YAML), '');
  assert.equal(said('component: Select, pick: ["select.choose.role:words", "button.choose.variant:border"]'), '', 'a part of several pieces');
  assert.match(problems(YAML.replace('purpose: Chọn công cụ trước khi chạy.\n', '')), /needs purpose.*contexts\/media\/shape\/record\.yaml/u);
  assert.match(problems(YAML.replace('purpose: Chọn công cụ trước khi chạy.', 'purpose: [a]')), /purpose is not a text/u);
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
const HOURS = 'fe/apps/app/src/app/branch/hours';
const invalid = (root: string): string => shapeFindings(root, galleryParams()).filter(({ code }) => code === 'HFS_APP_GALLERY_SHAPE_INVALID').map(({ message }) => message).join();
const looked = (more: string): string => `review: {by: claude-sonnet-5-6, at: "2026-12-30T03:00:00.000Z", ${more}}`;
const reviewed = (more: string): string => YAML.replace('review: null', looked(more));
const state = (yaml: string): string => { const { state: is, detail } = reviewState(recordOf(yaml) as Record<string, unknown>); return `${is}: ${detail}`; };
const reviewOf = (root: string): { by: string; seen: string[]; findings: unknown } => recordOf(fs.readFileSync(path.join(root, FILE), 'utf8'))?.['review'] as never;

test('a record written before its code is valid and planned; once it was looked at, what it names must be there', (t) => {
  const planned = PLANNED.replace('at: /branch', 'with: [fe/apps/app/src/components/blocks/Week]\nat: /branch');
  const root = repo(t, { [`${HOURS}/shape.yaml`]: planned });
  assert.equal(invalid(root), '');
  const all = run(root, 'review', '--all', ...MODEL);
  assert.deepEqual([all.code, all.out.includes(HOURS), /1 in the brief.*0 not ready, 1 planned/u.test(all.err)], [0, false, true], all.err);
  assert.match(run(root, 'review', 'hours', ...MODEL).err, /written before its code/u);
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
  assert.equal(problems(reviewed('seen: [main], findings: [{shape: main, says: x, fix: y, root: sample, law: contexts/ui/think/x.yaml, verdict: open}], ask: Which of the two?')), '');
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

test('where the one look stands', () => {
  const finding = (verdict: string): string => `seen: [main], findings: [{shape: main, says: x, verdict: ${verdict}, why: y}]`;
  assert.equal(state(YAML), 'none: nobody has looked yet');
  assert.equal(state(reviewed('seen: [main], findings: null')), 'waiting: the findings are not written yet');
  assert.equal(state(reviewed(`${finding('open')}, ask: Which?`)), 'needs-owner: the reviewer asks the owner');
  assert.equal(state(reviewed(finding('open'))), 'open: 1 open');
  assert.equal(state(reviewed(finding('fixed'))), 'ok: looked at by claude-sonnet-5-6');
  assert.equal(state(reviewed(finding('kept'))), 'ok: looked at by claude-sonnet-5-6');
  assert.equal(state(reviewed('seen: [old], findings: []')), 'stale: never looked at main');
});

test('a record gets one look: the brief names the sheet and the records, and no part and no reason', (t) => {
  const root = repo(t);
  assert.match(run(root, 'review', 'Use').err, /needs --by <model>/u);
  assert.equal(reviewOf(root), null);
  const first = run(root, 'review', 'Use', ...MODEL);
  assert.equal(first.code, 0, first.err);
  assert.match(first.out, /contexts\/ui\/judge\/order\.yaml[\s\S]*Sheet: \/#\/sheet\?things=Use\n[\s\S]*- fe\/apps\/web\/src\/components\/blocks\/Use\/shape\.yaml: main/u);
  assert.doesNotMatch(first.out, /select\.choose|Công cụ|Lời dẫn/u);
  assert.deepEqual([reviewOf(root).by, reviewOf(root).seen, reviewOf(root).findings], ['claude-sonnet-5-6', ['main'], null]);
  assert.equal(run(root, 'review', BLOCK).code, 0, 'a look nobody wrote is handed out again');
  const file = path.join(root, FILE);
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('findings: null', 'findings: []'));
  assert.match(run(root, 'review', 'Use').err, /gets no second look.*--again/u);
  const again = run(root, 'review', 'Use', '--again', '--out', 'brief.md');
  assert.equal(again.code, 0, again.err);
  assert.equal(reviewOf(root).findings, null);
  assert.match(fs.readFileSync(path.join(root, 'brief.md'), 'utf8'), /# One quick look at 1 record\n/u);
});

test('only the shape nobody saw is looked at', (t) => {
  const two = YAML.replace('shapes:\n', 'shapes:\n  bare: {title: Trơ, has: [tool]}\n').replace('review: null', looked('seen: [main], findings: []'));
  const root = repo(t, { [FILE]: two });
  const out = run(root, 'review', 'Use');
  assert.equal(out.code, 0, out.err);
  assert.match(out.out, /shape\.yaml: bare\n/u);
  assert.deepEqual(reviewOf(root).seen, ['main', 'bare']);
});

test('--all writes one brief for every record that is due, and says what stands in the way of the others', (t) => {
  const other = 'fe/apps/web/src/features/overlays/Cancel';
  const open = 'fe/apps/web/src/components/blocks/Open';
  const bad = 'fe/apps/web/src/components/blocks/Bad';
  const root = repo(t, {
    [`${other}/shape.yaml`]: YAML, [`${other}/index.tsx`]: '', [`${open}/index.tsx`]: '', [`${bad}/index.tsx`]: '',
    [`${open}/shape.yaml`]: reviewed('seen: [main], findings: [{shape: main, says: x, verdict: open}]'),
    [`${bad}/shape.yaml`]: YAML.replace('area: harness\n', ''),
    '.starcistacks/application-stacks.yaml': 'environments:\n  dev/app:\n    runtime: docker-compose\n    local: {basePort: 4000}\n',
  });
  const all = run(root, 'review', '--all', '--out', 'brief.md', ...MODEL);
  assert.equal(all.code, 1);
  assert.match(all.out, /open +apps\/web\/src\/components\/blocks\/Open +1 open[\s\S]*4 record\(s\): 2 in the brief brief\.md, 0 already looked at, 1 waiting for the builder or the owner, 1 not ready/u);
  assert.match(all.out, /not ready +apps\/web\/src\/components\/blocks\/Bad .*needs area/u);
  assert.match(fs.readFileSync(path.join(root, 'brief.md'), 'utf8'), /# One quick look at 2 records[\s\S]*Sheet: http:\/\/localhost:\d+\/#\/sheet\?things=Use,Cancel\n/u);
});

test('a last name two folders have is named whole', (t) => {
  const root = repo(t, { 'fe/apps/web/src/features/pages/Use/shape.yaml': YAML, 'fe/apps/web/src/features/pages/Use/index.tsx': '' });
  assert.match(run(root, 'review', 'Use', ...MODEL).err, /Use names 2 records/u);
  const out = run(root, 'review', 'fe/apps/web/src/components/blocks/Use/shape.yaml', ...MODEL);
  assert.equal(out.code, 0, out.err);
  assert.match(out.out, /things=apps\/web\/src\/components\/blocks\/Use\n/u);
  assert.equal(run(root, 'review', 'Gone').code, 2);
});
