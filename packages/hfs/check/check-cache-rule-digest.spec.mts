// The digest of a tool read from its installed packages (check/rule-digest.mts): what it rests on, and what is parsed for it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import ts from 'typescript';
import { toolDigest } from './rule-digest.mjs';

const CANON = 'node_modules/@starci/eslint-canon-x', HFS = 'node_modules/@starci/hfs';
/** One small install: a canon with five rules, the hfs runtime they lean on, and two packages from elsewhere. */
const INSTALL: Readonly<Record<string, string>> = {
  'package.json': '{"name":"app"}',
  [`${CANON}/package.json`]: '{"name":"@starci/eslint-canon-x","version":"1.0.0","type":"module","exports":{".":{"types":"./dist/index.d.ts","default":"./dist/index.js"}},"dependencies":{"helper":"1"}}',
  [`${CANON}/dist/index.js`]: `import { rules as text, recommended as textLevels } from "./text.js"
import { rules as typed } from "./typed.js"
import { rules as graph } from "./graph.js"
const wrapped = (rule) => rule
const CONTRIBUTIONS = [{ law: "text", rules: text }, { law: "typed", rules: typed }, { law: "graph", rules: graph }]
export const rules = Object.fromEntries(CONTRIBUTIONS.flatMap((entry) => Object.entries(entry.rules)).map(([name, rule]) => [name, wrapped(rule)]))
export default { rules }
`,
  [`${CANON}/dist/text.js`]: `import { shared, unused } from "./lib/shared.js"
import { stack } from "@starci/hfs/runtime/scripts/lib/stack.mjs"
/** what it says */
const word = { meta: { type: "problem" }, create: (context) => shared(context) }
const law = { create: () => stack() }
export const rules = { "word": word, "law": law }
export const recommended = {}
`,
  [`${CANON}/dist/lib/shared.js`]: `export const shared = (context) => ({ Program() { context.report("one") } })
export const unused = () => "nothing"
`,
  [`${CANON}/dist/typed.js`]: `import { helper } from "helper"
import { viewOf } from "@starci/hfs/runtime/scripts/lib/view-of.mjs"
const types = { create: (context) => helper(context.sourceCode.parserServices) }
const every = { create: (context) => context.sourceCode.parserServices.program.getSourceFiles() }
const slot = { create: (context) => viewOf(context) }
export const rules = { types, every, slot }
`,
  [`${CANON}/dist/graph.js`]: `import { projectGraph } from "@starci/hfs/runtime/scripts/hfs/project-graph.mjs"
const say = (finding) => finding.message
const projectRule = () => ({ create: () => projectGraph().map(say) })
export const rules = Object.fromEntries(["twin"].map((id) => [id, projectRule(id)]))
`,
  [`${HFS}/package.json`]: '{"name":"@starci/hfs","version":"6.0.0","type":"module","exports":{"./package.json":"./package.json","./runtime/*":"./runtime/*"}}',
  [`${HFS}/runtime/scripts/lib/stack.mjs`]: 'export const stack = () => ["runtime", "fe-stack.yaml"]\nexport const other = 1\n',
  [`${HFS}/runtime/scripts/lib/view-of.mjs`]: 'export const viewOf = (context) => context.settings.starci.hfs\n',
  [`${HFS}/runtime/scripts/hfs/project-graph.mjs`]: 'export const projectGraph = () => []\n',
  [`${HFS}/runtime/scripts/hfs/slot/view.mjs`]: 'const hfsView = (opened) => opened\nexport const openHfsView = () => hfsView({})\n',
  [`${HFS}/runtime/scripts/hfs/slot/slots.mjs`]: 'export const createSlotResolver = () => ({})\nexport const ruleParams = () => ({})\n',
  [`${HFS}/runtime/knowledge/fe-stack.yaml`]: 'react: 19\n',
  'node_modules/helper/package.json': '{"name":"helper","version":"1.0.0","dependencies":{"deep":"1"}}',
  'node_modules/helper/index.js': 'exports.helper = () => ({})\n',
  'node_modules/deep/package.json': '{"name":"deep","version":"1.0.0"}',
};
const replaced = (file: string, from: string, to: string): Record<string, string> => { const text = INSTALL[file] ?? ''; assert.ok(text.includes(from), `${file} holds ${from}`); return { [file]: text.replaceAll(from, to) }; };
test('a process parses a module once for all its digests, and again as soon as the file says something else', (context) => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rule-digest-once-')));
  context.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const write = (files: Readonly<Record<string, string>>): void => { for (const [file, text] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); fs.writeFileSync(path.join(root, file), text); } };
  write(INSTALL);
  const parsed: string[] = [];
  const counting = Object.create(ts, { createSourceFile: { value: (file: string, ...rest: [string, ts.ScriptTarget]) => { parsed.push(path.basename(file)); return ts.createSourceFile(file, ...rest); } } }) as typeof ts;
  const digest = (compiler = counting): string => toolDigest({ ts: compiler, entry: path.join(root, CANON, 'dist/index.js'), sideRoot: root, tools: [] });
  const first = digest();
  assert.ok(parsed.includes('shared.js'));
  parsed.length = 0;
  assert.equal(digest(), first);
  assert.deepEqual(parsed, []);
  const shared = `${CANON}/dist/lib/shared.js`;
  write(replaced(shared, 'report("one")', 'report("two")'));
  const second = digest();
  assert.notEqual(second, first);
  assert.deepEqual(parsed, ['shared.js']);
  assert.equal(digest(Object.create(ts) as typeof ts), second, 'as a process that parses everything says it');
  // the same text leads elsewhere once another file answers its import: what an import finds is never kept
  fs.rmSync(path.join(root, HFS), { recursive: true });
  assert.throws(() => digest(), /@starci\/hfs/u);
});
