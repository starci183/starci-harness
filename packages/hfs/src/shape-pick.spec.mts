// The pick of a part (PROJECT-GALLERY-11, -12): its form, what the tool counts in the code, when it suggests another component and when it stays silent, and the proposals for a law.
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { recordOf, recordProblems, type PickAnswer, type PickBook } from '../runtime/scripts/hfs/shape-yaml.mjs';
import { shapeMain } from '../uiaudit/shape-cli.mjs';
import { compilerOf, DrawnReader, type DrawnUse } from '../uiaudit/shape-drawn.mjs';

type Facts = Readonly<Record<string, number | string | boolean>>;
const row = (name: string, use: string, not: Record<string, string>): PickAnswer => ({ ref: `select.choose.role:${name}`, choice: 'select.choose.role', row: name, when: `when ${name}`, use, not });
const WORDS = row('words', 'RadioGroup', { Select: 'hides two answers' });
const SELECT = row('select', 'Select', { RadioGroup: 'pushes the form away' });
const ROWS = [WORDS, SELECT];
/** One choice, decided as the real file decides it. */
const decide = (_choice: string, facts: Facts): PickAnswer | undefined => {
  const [options, label] = [facts['options'], facts['label']];
  if (typeof options !== 'number' || facts['values'] !== 1) return undefined;
  if (options > 3) return SELECT;
  return typeof label !== 'number' ? undefined : label <= 16 ? WORDS : SELECT;
};
const BOOK: PickBook = {
  has: (ref) => ROWS.some((one) => one.ref === ref), near: () => ROWS.map((one) => one.ref), answer: (ref) => ROWS.find((one) => one.ref === ref), rows: () => ROWS,
  using: (component) => ROWS.filter((one) => one.use === component), decide,
  suggest: (component, facts) => { const led = ['Select', 'RadioGroup'].includes(component) ? decide('', facts) : undefined; return led?.use === component ? undefined : led; },
};

const BLOCK = 'fe/apps/web/src/components/blocks/Use';
const FILE = 'gallery/shapes/blocks/Use/shape.yaml';
const YAML = `schema: 2
kind: block
title: Xài
area: harness
source: ${BLOCK}
at: /use
parts:
  tool: {title: Công cụ}
  intro: {title: Lời dẫn}
shapes:
  main: {title: Đủ, has: [tool, intro], loading: false}
considered: []
review: null
`;
const APP: Record<string, string> = {
  'hfs.json': JSON.stringify({ hfs: 3, kind: 'app', project: 'pick-proof', sides: { fe: { apps: [{ name: 'web', kind: 'next' }], grammar: 'core' } } }),
  [`${BLOCK}/index.tsx`]: 'import { useScreen } from "@/hooks/use"\nimport { Base } from "./component"\nexport const Use = () => <Base {...useScreen()} />\n',
  [`${BLOCK}/component.tsx`]: `import { Section, Select } from "@starci/grammar/core"
export const Base = ({ data, on }) => <Section kind="list" items={[{ id: "tool", control: <Select label={data.toolLabel} appearance="compact" options={data.toolOptions} value={data.tool} onValueChange={on.choose} /> }]} />
`,
  'fe/apps/web/src/hooks/use/index.ts': 'export * from "./useScreen"\n',
  'fe/apps/web/src/hooks/use/useScreen.ts': 'import { TOOLS } from "@/modules/types"\nexport const useScreen = () => ({ data: { tool: "a", toolOptions: TOOLS.map((each) => ({ id: each, label: common.tools[each] })) } })\n',
  'fe/apps/web/src/modules/types/index.ts': 'export * from "./tools"\n',
  'fe/apps/web/src/modules/types/tools.ts': 'export const TOOLS = ["claude", "codex"] as const\n',
  'fe/apps/web/src/modules/i18n/messages/vi.json': JSON.stringify({ harness: { tools: { claude: 'Claude Code', codex: 'Codex', label: 'Công cụ' } } }),
  [FILE]: YAML,
  'gallery/shapes/blocks/Use/main.1440.png': 'a',
  'gallery/shapes/blocks/Use/main.390.png': 'b',
};

function repo(t: TestContext, files: Record<string, string> = {}): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-pick-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const [file, body] of Object.entries({ ...APP, ...files })) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), body);
  }
  return root;
}
const run = (root: string, book: PickBook | undefined, ...argv: string[]): { code: number; out: string; err: string } => {
  let [out, err] = ['', ''];
  const code = shapeMain(argv, { cwd: root, stdout: (text) => { out += text; }, stderr: (text) => { err += text; }, pick: book });
  return { code, out, err };
};
const status = (root: string): string => run(root, BOOK, 'status').out;
const uses = (root: string): DrawnUse[] => {
  const ts = compilerOf(root);
  assert.ok(ts !== null);
  return new DrawnReader(root, ts).usesOf([BLOCK]);
};
const drawn = (root: string): DrawnUse | undefined => uses(root).find((one) => one.component === 'Select');
/** The block with one Select, written as `attributes`, after `before`. */
const select = (attributes: string, before = ''): Record<string, string> => ({ [`${BLOCK}/component.tsx`]: `import { Select } from "@starci/grammar/core"\n${before}\nexport const Base = ({ view, tool }) => <Select ${attributes} value={tool} />\n` });

test('a pick is <id>:<row> of the pick files; a record without one stays valid', () => {
  const problems = (part: string, pick?: PickBook): string => recordProblems(recordOf(YAML.replace('{title: Công cụ}', `{title: Công cụ${part}}`)) as Record<string, unknown>, 'block', { exists: () => true, data: () => true, pick }).join('; ');
  assert.equal(problems('', BOOK), '');
  assert.equal(problems(', pick: "select.choose.role:words", why: Bảng chật', BOOK), '');
  assert.match(problems(', pick: "select.choose.role:gone"', BOOK), /parts\.tool\.pick names select\.choose\.role:gone.*near: select\.choose\.role:words/u);
  assert.match(problems(', pick: RadioGroup', BOOK), /write <id>:<row>/u);
  assert.equal(problems(', pick: "select.choose.role:gone"'), '', 'without the pick files only the form is judged');
  assert.match(problems(', pick: RadioGroup'), /write <id>:<row>/u);
});

test('options are counted through the hook, a barrel and the messages, and the place is named', (t) => {
  const use = drawn(repo(t));
  assert.deepEqual(use?.facts, { values: 1, options: 2, label: 11, named: true, pressed: false, toolbar: false });
  assert.match(use?.counted ?? '', /modules\/types\/tools\.ts:1$/u);
});

test('what the code does not tell is left out, never guessed', (t) => {
  const facts = (attributes: string, before?: string): Facts => drawn(repo(t, select(attributes, before)))?.facts ?? {};
  assert.equal(facts('options={view.options}')['options'], undefined, 'a name every file has');
  assert.equal(facts('options={[{ id: "all", label: "All" }, ...view.people]}')['options'], undefined, 'a list that is read');
  assert.equal(facts('options={LIST.filter((one) => one.isOn)}', 'const LIST = [{ id: "a", label: "A" }]')['options'], undefined);
  assert.equal(facts('options={[{ id: "a", label: "A" }, tool && { id: "b", label: "B" }]}')['options'], undefined, 'an entry that may be missing');
  const known = facts('options={[{ id: "a", label: "One" }, { id: "b", label: words.b }]}');
  assert.equal(known['options'], 2);
  assert.equal(known['label'], undefined, 'a label that is not read');
  assert.deepEqual(uses(repo(t, select('isLoading options={[]}'))), [], 'a skeleton is not what the reader gets');
  assert.equal(facts('appearance="compact" options={[{ id: "a", label: "One" }]}')['toolbar'], true);
});

test('a label is read from the messages: by its namespace, by a map of words, and not when a key says two things', (t) => {
  const messages = (value: unknown): Record<string, string> => ({ 'fe/apps/web/src/modules/i18n/messages/vi.json': JSON.stringify(value) });
  const two = 'options={[{ id: "a", label: t("one") }, { id: "b", label: t("two") }]}';
  const label = (files: Record<string, string>): unknown => drawn(repo(t, files))?.facts['label'];
  const both = messages({ use: { one: 'Một', two: 'Hai hai' }, other: { two: 'Một câu khác hẳn' } });
  assert.equal(label({ ...both, ...select(two, 'const t = useTranslations("use")') }), 7);
  assert.equal(label({ ...both, ...select(two) }), undefined, 'the namespace is not known and `two` says two things');
  assert.equal(label({ ...messages({ use: { one: 'Một {n}', two: 'Hai' } }), ...select(two, 'const t = useTranslations("use")') }), undefined, 'a value goes into the words');
  const words = 'const t = useTranslations("use")\nconst copy = { names: { a: t("one"), b: t("two") } }\nconst IDS = ["a", "b"] as const';
  assert.equal(label({ ...both, ...select('options={IDS.map((one) => ({ id: one, label: copy.names[one] }))}', words) }), 7);
});

test('status suggests, with the part and the facts, and never fails for it', (t) => {
  const ran = run(repo(t), BOOK, 'status');
  assert.equal(ran.code, 0);
  assert.match(ran.out, /pick +blocks\/Use +tool: 2 options, longest label 11 characters, draws Select \(.*component\.tsx:2; counted at .*tools\.ts:1\); suggested RadioGroup \(select\.choose\.role:words\).*keeping it takes a `why`/u);
  assert.match(ran.out, /1 suggestion\(s\), none of them blocks/u);
  assert.match(run(repo(t), undefined, 'status').out, /picks: not compared, the pick files are not at hand/u);
});

test('it falls silent on an accepted why, on a finding that names the row, and when a fact is missing', (t) => {
  const part = (more: string): string => status(repo(t, { [FILE]: YAML.replace('{title: Công cụ}', `{title: Công cụ, ${more}}`) }));
  assert.doesNotMatch(part('pick: "select.choose.role:select", why: Hàng cài đặt chật'), /suggested/u);
  assert.match(part('pick: "select.choose.role:select"'), /suggested RadioGroup/u, 'a departure says why');
  assert.match(part('why: Đứng đầu trang'), /suggested RadioGroup/u, 'a why without a pick answers nothing');
  const review = 'review: {builder: a, reviewer: b, rounds: [{n: 1, at: "2026-12-23T00:00:00.000Z", shots: {}, findings: [{shape: main, law: "select.choose.role:words", says: x, verdict: kept, why: y}]}]}';
  assert.doesNotMatch(status(repo(t, { [FILE]: YAML.replace('review: null', review) })), /suggested/u);
  assert.doesNotMatch(status(repo(t, select('options={[{ id: "a", label: words.a }, { id: "b", label: words.b }]}'))), /suggested/u, 'the longest label is not known');
  assert.doesNotMatch(status(repo(t, select('options={[{ id: "a", label: "A", description: "Một câu" }, { id: "b", label: "B", description: "Một câu" }]}'))), /suggested/u, 'options that need a sentence are no bare names');
  assert.doesNotMatch(status(repo(t, { ...select('appearance="compact" options={[{ id: "a", label: "A" }, { id: "b", label: "B" }]}') })), /suggest/u, 'a toolbar is another row');
});

test('a suggestion whose part is not known is counted in the status and told in the brief', (t) => {
  const root = repo(t, { ...select('options={[{ id: "a", label: "A" }, { id: "b", label: "B" }]}'), [FILE]: YAML.replace('  tool:', '  who:').replace('[tool,', '[who,') });
  assert.match(status(root), /picks: 0 suggestion\(s\), and 1 on a part the code does not name/u);
  assert.doesNotMatch(status(root), /^pick /mu);
  assert.match(run(root, BOOK, 'review', 'blocks/Use', '--builder', 'a', '--reviewer', 'b').out, /- a part the code does not name \(look whether it stands on these pictures\): 2 options/u);
});

test('a part that picks another component than the code draws is told', (t) => {
  const root = repo(t, { ...select('options={view.people}'), [FILE]: YAML.replace('{title: Công cụ}', '{title: Công cụ, pick: "select.choose.role:words"}').replace('  tool:', '  who:').replace('[tool,', '[who,') });
  assert.match(status(root), /who: picks RadioGroup \(select\.choose\.role:words\), and the code draws Select/u);
});

test('the brief carries each difference as evidence for question 5, and the row where they agree', (t) => {
  const brief = (files?: Record<string, string>): string => { const ran = run(repo(t, files), BOOK, 'review', 'blocks/Use', '--builder', 'a', '--reviewer', 'b'); assert.equal(ran.code, 0, ran.err); return ran.out; };
  assert.match(brief(), /## Picked and drawn, for question 5\nAnswer each line[^\n]*\n- tool: 2 options.*suggested RadioGroup/u);
  assert.match(brief(select('options={[{ id: "a", label: "1" }, { id: "b", label: "2" }, { id: "c", label: "3" }, { id: "d", label: "4" }]}')), /These agree[^\n]*\n- tool: .*`pick: select\.choose\.role:select`/u);
  assert.match(brief(), /review\.proposals/u);
});

test('a proposal for a law stays in the review from round to round and is listed with its picture', (t) => {
  const with_ = (proposals: string): string => YAML.replace('review: null', `review: {builder: a, reviewer: b, proposals: ${proposals}, rounds: [{n: 1, at: "2026-12-23T00:00:00.000Z", shots: {}, findings: []}]}`);
  const root = repo(t, { [FILE]: with_('[{picture: main.390, says: Hai hàng nút sát nhau trông nặng}]') });
  assert.match(run(root, BOOK, 'status', '--proposals').out, /blocks\/Use\/main\.390\.png  Hai hàng nút sát nhau trông nặng\nshapes: 1 proposal/u);
  assert.equal(run(root, BOOK, 'review', 'blocks/Use').code, 0);
  assert.match(run(root, BOOK, 'status', '--proposals').out, /1 proposal/u);
  assert.match(run(repo(t, { [FILE]: with_('[{says: x}]') }), BOOK, 'review', 'blocks/Use').err, /review\.proposals is not a list/u);
});
