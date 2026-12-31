// What a lint rule is made of (cache/rule-digest.mts), read from installed packages: which rules a change of a package moves, and that none it can alter stays.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';
import type { TestContext } from 'node:test';
import { owedRules, readTable, ruleTable, stampOf, toolDigest, type ConfigBlock, type RuleTable } from './rule-digest.mjs';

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
  [`${HFS}/runtime/scripts/hfs/view.mjs`]: 'const hfsView = (opened) => opened\nexport const openHfsView = () => hfsView({})\n',
  [`${HFS}/runtime/scripts/hfs/slots.mjs`]: 'export const createSlotResolver = () => ({})\nexport const ruleParams = () => ({})\n',
  [`${HFS}/runtime/knowledge/fe-stack.yaml`]: 'react: 19\n',
  'node_modules/helper/package.json': '{"name":"helper","version":"1.0.0","dependencies":{"deep":"1"}}',
  'node_modules/helper/index.js': 'exports.helper = () => ({})\n',
  'node_modules/deep/package.json': '{"name":"deep","version":"1.0.0"}',
};
const RULES = ['every', 'law', 'slot', 'twin', 'types', 'word'].map((name) => `x/${name}`);

async function tableOf(context: TestContext, change: Readonly<Record<string, string>> = {}, options: { view?: unknown; config?: (blocks: ConfigBlock[]) => ConfigBlock[] } = {}): Promise<RuleTable> {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rule-digest-')));
  context.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const [file, text] of Object.entries({ ...INSTALL, ...change })) { fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); fs.writeFileSync(path.join(root, file), text); }
  const entry = path.join(root, CANON, 'dist/index.js');
  const loaded = await import(pathToFileURL(entry).href) as { default: { rules: Record<string, unknown> } };
  const blocks: ConfigBlock[] = [{ files: ['**/*.ts'], languageOptions: { parserOptions: { tsconfigRootDir: root } }, plugins: { x: loaded.default }, settings: { starci: { hfs: {} } }, rules: Object.fromEntries(Object.keys(loaded.default.rules).map((name) => [`x/${name}`, 'error'])) }];
  return ruleTable({ ts, packages: [{ name: '@starci/eslint-canon-x', entry, loaded }], config: options.config?.(blocks) ?? blocks, sideRoot: root, appRoot: root, manifests: 'm', view: options.view ?? { slots: 1 } });
}
const replaced = (file: string, from: string, to: string): Record<string, string> => { const text = INSTALL[file] ?? ''; assert.ok(text.includes(from), `${file} holds ${from}`); return { [file]: text.replaceAll(from, to) }; };
const moved = (before: RuleTable, now: RuleTable): string[] => Object.keys({ ...before.rules, ...now.rules }).filter((rule) => before.rules[rule] !== now.rules[rule]).sort();

test('the table says of each rule what it needs, the same on every machine', async (context) => {
  const one = await tableOf(context), two = await tableOf(context);
  assert.deepEqual(Object.keys(one.rules), RULES);
  assert.deepEqual([one.graph, one.program, one.untyped, one.unfollowed], [['x/twin'], ['x/every'], ['x/law', 'x/slot', 'x/word'], []]);
  assert.deepEqual(two, one);
});

test('a raised number, a comment and code no rule reaches move nothing', async (context) => {
  const before = await tableOf(context);
  const after = await tableOf(context, {
    ...replaced(`${CANON}/package.json`, '"version":"1.0.0"', '"version":"2.0.0"'), ...replaced(`${HFS}/package.json`, '"version":"6.0.0"', '"version":"7.0.0"'),
    ...replaced(`${CANON}/dist/text.js`, 'what it says', 'said in other words'), ...replaced(`${CANON}/dist/lib/shared.js`, '"nothing"', '"something"'), ...replaced(`${HFS}/runtime/scripts/lib/stack.mjs`, 'other = 1', 'other = 2'),
    ...replaced(`${HFS}/runtime/scripts/hfs/project-graph.mjs`, '[]', '[1].slice(1)'),
  });
  assert.deepEqual(after, before);
});

test('literal message edits keep only the auxiliary behavior digest, including the same text in the rule body', async (context) => {
  const law = (message: string, match = 'old {{id}}', key = 'hit') => replaced(
    `${CANON}/dist/text.js`, 'const word = { meta: { type: "problem" }, create: (context) => shared(context) }',
    `const word = { meta: { type: "problem", messages: { ${key}: "${message}" } }, create(context) { return { Identifier(node) { if (node.name === "${match}") context.report({ node, messageId: "hit" }) } } } }`,
  );
  const before = await tableOf(context, law('old {{id}}'));
  const after = await tableOf(context, law('new {{id}}'));
  const behavior = before.behavior?.['x/word'];
  assert.ok(behavior);
  assert.deepEqual(moved(before, after), ['x/word']);
  assert.equal(after.behavior?.['x/word'], behavior);
  assert.notEqual(stampOf(before), stampOf(after));
  assert.deepEqual(readTable(before, stampOf(before)), before);
  for (const change of [law('old {{id}}', 'new'), law('old {{id}}', 'old {{id}}', 'other'), law('old {{value}}')]) {
    assert.notEqual((await tableOf(context, change)).behavior?.['x/word'], behavior);
  }
  const helper = (value: string) => ({ ...law('old {{id}}'), ...replaced(`${CANON}/dist/lib/shared.js`, '"one"', JSON.stringify(value)) });
  const readsHelper = (value: string) => ({ ...helper(value), [`${CANON}/dist/text.js`]: (law('old {{id}}')[`${CANON}/dist/text.js`] ?? '').replace('return { Identifier(node)', 'shared(context); return { Identifier(node)') });
  const first = (await tableOf(context, readsHelper('one'))).behavior?.['x/word'];
  assert.ok(first);
  assert.notEqual((await tableOf(context, readsHelper('two'))).behavior?.['x/word'], first);
  const aliases = (reverse: boolean, reword = true) => {
    const text = `${CANON}/dist/text.js`, lib = `${CANON}/dist/lib/shared.js`;
    const body = law(reverse && reword ? 'new {{id}}' : 'old {{id}}')[text] ?? '';
    return { [text]: body.replace('shared, unused', reverse ? 'unused as a, shared as b' : 'shared as a, unused as b')
      .replace('if (node.name ===', 'if (a() && !b() && node.name ==='), [lib]: 'export const shared = () => true; export const unused = () => false;' };
  };
  const normal = (await tableOf(context, aliases(false))).behavior?.['x/word'];
  assert.ok(normal);
  const oldBindings = await tableOf(context, aliases(false));
  const swapped = await tableOf(context, aliases(true, false));
  assert.deepEqual(owedRules(oldBindings, swapped)?.moved, ['x/word']);
  assert.notEqual((await tableOf(context, aliases(true))).behavior?.['x/word'], normal);
  const lowered = await tableOf(context, law('old {{id}}'), { config: (blocks) => [...blocks, { files: ['src/**'], rules: { 'x/word': 'warn' } }] });
  assert.notEqual(lowered.behavior?.['x/word'], behavior);
  const legacy = { ...before };
  delete legacy.behavior;
  assert.deepEqual(readTable(legacy, stampOf(legacy)), legacy);
  assert.equal(readTable({ ...before, behavior: { 'x/word': 42 } }, stampOf(before)), undefined);
  assert.equal(readTable({ ...before, behavior: { 'x/word': 'a'.repeat(64) } }, stampOf(before)), undefined);
});

test('rules that can read their messages or whose definitions are not literal keep only their ordinary digest', async (context) => {
  const original = 'const word = { meta: { type: "problem" }, create: (context) => shared(context) }';
  const law = (body: string, message = '"first"', prefix = '') => replaced(`${CANON}/dist/text.js`, original,
    `${prefix}const word = { meta: { messages: { hit: ${message} } }, create(context) { ${body} } }`);
  for (const changed of [
    law('return this.meta.messages.hit'),
    { ...law('return {}'), ...replaced(`${CANON}/dist/index.js`, 'const CONTRIBUTIONS =', 'const observed = text.word.meta.messages.hit; const CONTRIBUTIONS =') },
    { ...law('return shared(context)'), ...replaced(`${CANON}/dist/lib/shared.js`, 'export const shared = (context) =>',
      'import helper from "helper"; export const shared = (context) => helper(context) ||') },
    { ...law('return shared(context)'), ...replaced(`${CANON}/dist/lib/shared.js`, 'export const shared = (context) =>',
      'import { readFileSync } from "node:fs"; export const shared = (context) => readFileSync(context.filename) ||') },
    { ...law('return shared(context)'), ...replaced(`${CANON}/dist/lib/shared.js`, 'export const shared = (context) =>',
      'import { default as plugin } from "../index.js"; export const shared = (context) => plugin["rules"].word.meta.messages.hit ||') },
    { ...law('return {}'), ...replaced(`${CANON}/dist/index.js`, '(rule) => rule', '((rule) => { spy(rule); return rule }); import { helper as spy } from "helper"') },
    { ...law('return {}'), ...replaced(`${CANON}/dist/index.js`, '(rule) => rule', '(rule) => { const values = Object.getOwnPropertyNames(rule); return rule }') },
    law('return this["meta"]["messages"].hit'),
    law('return word.meta.messages.hit'),
    { ...law('return {}'), ...replaced(`${CANON}/dist/index.js`, '(rule) => rule', '(rule) => { for (const [name, value] of Object.entries(rule)) rule.seen = value; return rule }') },
    law('return rules.word.meta.messages.hit'),
    law('return look()', '"first"', 'const look = () => word.meta.messages.hit\n'),
    law('return {}', 'String("first")'),
    law('return {}', '"first", ...{ hit: "second" }'),
    { ...law('return {}'), ...replaced(`${CANON}/dist/index.js`, '(rule) => rule', '(rule) => { const info = rule["meta"]; if (info) rule.seen = info["messages"]; return rule }') },
    { ...law('return {}'), ...replaced(`${CANON}/dist/index.js`, '(rule) => rule', '(rule) => { const { meta } = rule; rule.seen = meta; return rule }') },
    { ...law('return {}'), ...replaced(`${CANON}/dist/index.js`, '(rule) => rule', '(rule) => { rule.create = () => ({}); return rule }') },
  ]) {
    const table = await tableOf(context, changed);
    assert.ok(table.rules['x/word']);
    assert.equal(table.behavior?.['x/word'], undefined);
  }
});

const MOVES: readonly (readonly [string, Record<string, string>, readonly string[]])[] = [
  ['its own code', replaced(`${CANON}/dist/text.js`, '"problem"', '"suggestion"'), ['x/word']],
  ['a helper of the canon', replaced(`${CANON}/dist/lib/shared.js`, '"one"', '"two"'), ['x/word']],
  ['a helper of @starci/hfs', replaced(`${HFS}/runtime/scripts/lib/stack.mjs`, '"runtime"', '"other"'), ['x/law']],
  ['a data file it names', { [`${HFS}/runtime/knowledge/fe-stack.yaml`]: 'react: 20\n' }, ['x/law']],
  ['a package from elsewhere', replaced('node_modules/helper/package.json', '"version":"1.0.0"', '"version":"1.1.0"'), ['x/types']],
  ['a package that one depends on', replaced('node_modules/deep/package.json', '"version":"1.0.0"', '"version":"1.1.0"'), ['x/types']],
  ['how a graph finding is reported', replaced(`${CANON}/dist/graph.js`, 'finding.message', '`${finding.message}.`'), ['x/twin']],
  ['the code that answers the slot view', replaced(`${HFS}/runtime/scripts/hfs/slots.mjs`, 'createSlotResolver = () => ({})', 'createSlotResolver = () => ({ a: 1 })'), ['x/slot']],
  ['the wrapper the entry puts around every rule', replaced(`${CANON}/dist/index.js`, '(rule) => rule', '(rule) => { rule.seen = true; return rule }'), RULES],
  ['a statement that acts beside a helper', { [`${CANON}/dist/lib/shared.js`]: `${INSTALL[`${CANON}/dist/lib/shared.js`] ?? ''}globalThis.seen = 1\n` }, ['x/word']],
];
for (const [what, change, rules] of MOVES) test(`a change of ${what} moves the rules that reach it and no other`, async (context) => {
  assert.deepEqual(moved(await tableOf(context), await tableOf(context, change)), rules);
});

test('the value of the slot view, a level and a moved block move their rules; the parser options move the frame', async (context) => {
  const before = await tableOf(context);
  assert.deepEqual(moved(before, await tableOf(context, {}, { view: { slots: 2 } })), ['x/slot']);
  const lowered = await tableOf(context, {}, { config: (blocks) => [...blocks, { files: ['a/**'], rules: { 'x/word': 'warn' } }] });
  assert.deepEqual([moved(before, lowered), lowered.frame], [['x/word'], before.frame]);
  const swapped = await tableOf(context, {}, { config: (blocks) => [{ files: ['a/**'], rules: { 'x/word': 'warn' } }, ...blocks] });
  assert.deepEqual(moved(lowered, swapped), ['x/word']);
  const other = await tableOf(context, {}, { config: (blocks) => blocks.map((block) => ({ ...block, languageOptions: { parserOptions: { projectService: true } } })) });
  assert.notEqual(other.frame, before.frame);
});

test('a rule that may read the code of a declaration in another file is deep; one that asks only for its type is not', async (context) => {
  const before = await tableOf(context);
  assert.deepEqual([before.deep, before.noted, before.disk], [[], [], []]);
  const typed = (body: string): Record<string, string> => replaced(`${CANON}/dist/typed.js`, 'const types = { create: (context) => helper(context.sourceCode.parserServices) }', `const types = { create: (context) => helper(${body}) }`);
  assert.deepEqual((await tableOf(context, typed('context.sourceCode.parserServices.checker.getSymbol(1).valueDeclaration.initializer'))).deep, ['x/types']);
  assert.deepEqual((await tableOf(context, typed('context.sourceCode.parserServices.checker.getSymbol(1).name'))).deep, []);
  // a rule that opens files itself may open the imported one, and a manifest
  const opens = await tableOf(context, replaced(`${CANON}/dist/text.js`, 'const law = { create: () => stack() }', 'import { readFileSync } from "node:fs"\nconst law = { create: () => readFileSync("package.json") }'));
  assert.deepEqual([opens.deep, opens.disk], [['x/law'], ['x/law']]);
});

test('a rule that goes to other files only through the door of its canon stands by its notes; one name past the door asks the imports as well', async (context) => {
  const door = { [`${CANON}/dist/lib/foreign.js`]: 'export const declarationsOf = (symbol) => symbol.getDeclarations()\nexport const programSourcesOf = (program) => program.getSourceFiles()\n' };
  const typed = (body: string): Record<string, string> => ({ ...door, [`${CANON}/dist/typed.js`]: `import { declarationsOf, programSourcesOf } from "./lib/foreign.js"\n${(INSTALL[`${CANON}/dist/typed.js`] ?? '').replace('const types = { create: (context) => helper(context.sourceCode.parserServices) }', `const types = { create: (context) => ${body} }`)}` });
  const through = await tableOf(context, typed('declarationsOf(context.sourceCode.parserServices.symbol)[0].initializer'));
  assert.deepEqual([through.noted, through.deep, through.program], [['x/types'], [], ['x/every']]);
  assert.deepEqual((await tableOf(context, typed('programSourcesOf(context.sourceCode.parserServices.program)'))).noted, ['x/types']);
  const past = await tableOf(context, typed('declarationsOf(context.sourceCode.parserServices.symbol)[0].initializer ?? context.symbol.valueDeclaration.body'));
  // past the door the rule is `deep`, and what it read through the door (a walk, a file opened by hand) still stands by the notes beside that
  assert.deepEqual([past.noted, past.deep, past.program], [['x/types'], ['x/types'], ['x/every']]);
  assert.equal(through.untyped.includes('x/types'), false);
});

test('a rule of another plugin is placed by the code it loads; one whose code is not found may reach everything its package can', async (context) => {
  const other = (name: string, files: Record<string, string>): Record<string, string> => Object.fromEntries(Object.entries({ 'package.json': JSON.stringify({ name, version: '1.0.0' }), ...files }).map(([file, text]) => [`node_modules/${name}/${file}`, text]));
  const plain = 'exports.rule = { create: () => ({}) }\n', wrapped = (rules: string): string => `const make = (create) => ({ create })\nmodule.exports = { meta: { name: NAME }, rules: { ${rules} } }\n`;
  const files = {
    ...other('plugin-a', { 'index.js': 'module.exports = { rules: { plain: require("./plain").rule, typed: require("./typed").rule, disk: require("./disk").rule, all: require("./all").rule } }\n', 'plain.js': plain, 'typed.js': `const { services } = require("./lib")\n${plain}`, 'lib.js': 'exports.services = (context) => context.sourceCode.parserServices\n', 'disk.js': `const fs = require("node:fs")\n${plain}`, 'all.js': `exports.walk = (program) => program.getSourceFiles()\n${plain}` }),
    ...other('plugin-b', { 'index.js': wrapped('one: make(() => ({}))').replace('NAME', '"plugin-b"'), 'unused.js': 'const fs = require("fs")\n' }),
    ...other('plugin-c', { 'index.js': wrapped('one: make(() => ({}))').replace('NAME', 'undefined') }),
  };
  const table = await tableOf(context, files, { config: (blocks) => {
    const root = (blocks[0]?.['languageOptions'] as { parserOptions: { tsconfigRootDir: string } }).parserOptions.tsconfigRootDir, load = createRequire(path.join(root, 'package.json'));
    const [a, b, c] = ['plugin-a', 'plugin-b', 'plugin-c'].map((name) => load(name) as unknown);
    const more: ConfigBlock = { plugins: { a, b, c, 'project-ext': { rules: { own: { create: () => ({}) } } } }, rules: { 'a/plain': 'error', 'a/typed': 'error', 'a/disk': 'error', 'a/all': 'error', 'b/one': 'error', 'c/one': 'error', 'project-ext/own': 'error', 'no-debugger': 'error' } } as ConfigBlock;
    return [...blocks, more];
  } });
  const outside = (rules: readonly string[]): string[] => rules.filter((rule) => !rule.startsWith('x/'));
  assert.deepEqual(outside(table.deep), ['a/typed', 'c/one', 'project-ext/own']);
  assert.deepEqual(outside(table.disk), ['a/disk', 'b/one', 'c/one', 'project-ext/own']);
  assert.deepEqual(outside(table.program), ['a/all', 'c/one', 'project-ext/own']);
});

test('a rule that runs code nobody can read moves with every change of its packages, and is named', async (context) => {
  const opaque = replaced(`${CANON}/dist/text.js`, 'create: () => stack()', 'create: () => new Function("return 1")()');
  const before = await tableOf(context, opaque), after = await tableOf(context, { ...opaque, ...replaced(`${CANON}/dist/lib/shared.js`, '"nothing"', '"something"') });
  assert.deepEqual([before.unfollowed, moved(before, after)], [['x/law'], ['x/law']]);
});

test('a rule the entry publishes as another object than its law declares cannot be followed', async (context) => {
  const table = await tableOf(context, replaced(`${CANON}/dist/index.js`, '(rule) => rule', '(rule) => ({ ...rule })'));
  assert.deepEqual(table.unfollowed, RULES);
});

test('an import of a @starci package that is not installed is an error, never a table', async (context) => {
  await assert.rejects(tableOf(context, replaced(`${CANON}/dist/graph.js`, 'project-graph.mjs', 'absent.mjs')));
});


test('a namespace import follows a barrel that exports a locally imported binding', async (context) => {
  const file = CANON + '/dist/text.js';
  const change = (value: number) => ({
    ...replaced(file, 'import { shared, unused } from "./lib/shared.js"', 'import * as ns from "./lib/barrel.js"; const shared = ns.shared'),
    [CANON + '/dist/lib/barrel.js']: 'import { shared } from "./shared.js"; export { shared }',
    [CANON + '/dist/lib/shared.js']: 'export const shared = () => ' + value,
  });
  const before = await tableOf(context, change(1));
  const after = await tableOf(context, change(2));
  assert.deepEqual(owedRules(before, after)?.moved, ['x/word']);
});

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
