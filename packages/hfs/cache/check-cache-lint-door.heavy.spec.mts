// A raise of the lint packages, seen from the door: the session on disk decides, `cachedLinters` judges, the records are written and read back (contexts/lane/cache/invalidated-by.yaml).
// Every play starts from the records an earlier run left, changes one thing, and is held against a run over the same tree that reads no record.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import type { TestContext } from 'node:test';
import { ratchetFindings, stagedTouched } from '../lint/ratchet.mjs';
import { git } from './git.mjs';
import { hashText } from './hash.mjs';
import { silentProgress } from './progress.mjs';
import { createDiskSession } from './session.mjs';
import { cachedLinters, type LinterRunner } from '../lint/run.mjs';
import { loadSlotManifest, readRepoDeclaration } from '../runtime/scripts/hfs/slots.mjs';

const S = 'node_modules/@starci', BE = `${S}/eslint-canon-be`, FE = `${S}/eslint-canon-fe`, GRAMMAR = `${S}/eslint-grammar`, STYLE = `${S}/stylelint-canon`, HFS = `${S}/hfs`;
const manifest = (name: string): string => JSON.stringify({ name, version: '1.0.0', type: 'module', exports: { '.': './index.mjs', './package.json': './package.json', './runtime/*': './runtime/*' } });
/** A canon of made-up rules: each answers the words it finds in a file. */
const canon = (side: 'be' | 'fe'): string => `import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { rules } from './rules.mjs';
import { buildProjectGraph } from '@starci/hfs/runtime/scripts/hfs/project-graph.mjs';
const plugin = { rules };
export default plugin;
export const loadHfs = (url) => JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(url)), '../hfs.json'), 'utf8')).sides.${side};
export const ${side === 'be' ? 'starciBeConfig' : 'starciFeConfig'} = ({ hfs }) => [{ files: ['src/**/*.ts'], languageOptions: { parserOptions: { projectService: true } }, plugins: { x: plugin }, settings: { starci: { hfs } }, rules: Object.fromEntries(Object.keys(rules).map((name) => ['x/' + name, 'error'])) }];
export const crossFileInputs = [];
export const projectGraph = ({ repoRoot }) => ({ byFile: ${side === 'be' ? 'buildProjectGraph(repoRoot)' : '{}'} });
`;
const APP: Readonly<Record<string, string>> = {
  'package.json': '{"name":"app","private":true,"workspaces":["be","fe","packages/*"],"scripts":{"dev":"run"},"devDependencies":{"@starci/hfs":"1.0.0"}}',
  'hfs.json': JSON.stringify({ hfs: 3, kind: 'app', project: 'fixture', sides: { be: { apps: [{ name: 'api', kind: 'api' }] }, fe: { grammar: 'core', apps: [{ name: 'web', kind: 'next' }] } } }),
  'packages/shared/package.json': '{"name":"shared","exports":{".":"./src/index.ts"}}',
  'packages/shared/src/index.ts': 'export type Shared = string\n',
  'packages/shared/src/other.ts': 'export type Shared = number\n',
  ...Object.fromEntries(['be', 'fe'].flatMap((side) => [
    [`${side}/package.json`, `{"name":"${side}"}`], [`${side}/tsconfig.json`, '{"extends":"@starci/tsconfig/base.json"}'], [`${side}/eslint.config.mjs`, 'export default []\n'],
    [`${side}/src/a.ts`, 'export const a = "ONE"\n'], [`${side}/src/b.ts`, 'export const b = "TWO"\n'], [`${side}/src/c.ts`, 'export const c = "THREE"\n'],
  ])),
  'be/src/d.ts': 'import type { Shared } from "shared"\nexport const d: Shared = "FOUR"\n',
  'fe/apps/web/src/app/globals.css': 'a { color: red }\n',
  [`${BE}/package.json`]: manifest('@starci/eslint-canon-be'),
  [`${BE}/index.mjs`]: canon('be'),
  [`${BE}/rules.mjs`]: `import { said } from './said.mjs';
import { helper } from '@starci/hfs/runtime/scripts/lib/helper.mjs';
import { projectGraph } from '@starci/hfs/runtime/scripts/hfs/project-graph.mjs';
const one = { create: (context) => said(context, 'ONE') };
const two = { create: (context) => helper(context, 'TWO') };
const slot = { create: (context) => (context.settings.starci.hfs.apps.length > 1 ? said(context, 'THREE') : []) };
const twin = { create: (context) => projectGraph().filter((found) => found.file === context.file).map((found) => found.message) };
export const rules = { one, two, slot, twin };
`,
  [`${BE}/said.mjs`]: 'export const said = (context, word) => (context.text.includes(word) ? [`holds ${word}`] : []);\n',
  [`${FE}/package.json`]: manifest('@starci/eslint-canon-fe'),
  [`${FE}/index.mjs`]: canon('fe'),
  [`${FE}/rules.mjs`]: "const one = { create: (context) => (context.text.includes('ONE') ? ['holds ONE'] : []) };\nexport const rules = { one };\n",
  [`${GRAMMAR}/package.json`]: manifest('@starci/eslint-grammar'),
  [`${GRAMMAR}/index.mjs`]: "import { rules } from './rules.mjs';\nconst plugin = { rules };\nexport default plugin;\nexport const grammarConfig = () => [{ files: ['src/**/*.ts'], plugins: { g: plugin }, rules: { 'g/tone': 'error' } }];\nexport const crossFileInputs = [];\n",
  [`${GRAMMAR}/rules.mjs`]: "const tone = { create: (context) => (context.text.includes('TWO') ? ['tone TWO'] : []) };\nexport const rules = { tone };\n",
  [`${STYLE}/package.json`]: manifest('@starci/stylelint-canon'),
  [`${STYLE}/index.mjs`]: 'export default {};\nexport const crossFileInputs = [];\nexport const banned = "blue";\n',
  [`${S}/tsconfig/package.json`]: '{"name":"@starci/tsconfig","version":"1.0.0"}',
  [`${S}/tsconfig/base.json`]: '{"compilerOptions":{"module":"esnext","moduleResolution":"bundler","strict":true}}',
  [`${HFS}/package.json`]: manifest('@starci/hfs'),
  [`${HFS}/CHANGELOG.md`]: '1.0.0\n',
  [`${HFS}/lint/run.mjs`]: 'import { note } from "./note.mjs";\nconst owed = (file) => file;\nexport const cachedLinters = (files) => files.map(owed);\nexport const printed = () => note;\n',
  [`${HFS}/lint/note.mjs`]: 'export const note = "judged";\n',
  [`${HFS}/lint/eslint-list.cjs`]: 'exports.lint = () => 1;\n',
  [`${HFS}/lint/bound-sys.cjs`]: 'exports.bound = () => 1;\n',
  [`${HFS}/runtime/scripts/lib/helper.mjs`]: 'export const helper = (context, word) => (context.text.includes(word) ? [`holds ${word}`] : []);\nexport const unused = 1;\n',
  [`${HFS}/runtime/scripts/hfs/project-graph.mjs`]: 'const found = [];\nexport const projectGraph = () => found;\nexport const buildProjectGraph = () => Object.fromEntries(found.map(({ file, message }) => [file, [{ rule: "x/twin", code: "TWIN", line: 1, column: 1, message }]]));\n',
  [`${HFS}/runtime/scripts/hfs/view.mjs`]: 'const hfsView = (opened) => opened;\nexport const openHfsView = () => hfsView({});\n',
  [`${HFS}/runtime/scripts/hfs/slots.mjs`]: `import fs from 'node:fs';
import path from 'node:path';
export const createSlotResolver = () => ({});
export const ruleParams = () => ({});
export const openHfs = ({ repoRoot }) => ({ manifest: {}, repo: JSON.parse(fs.readFileSync(path.join(repoRoot, '../hfs.json'), 'utf8')).sides[path.basename(repoRoot)] });
`,
  'node_modules/typescript/package.json': '{"name":"typescript","version":"1.0.0","main":"index.js"}',
  'node_modules/typescript/index.js': `module.exports = require(${JSON.stringify(createRequire(import.meta.url).resolve('typescript'))});\n`,
  'node_modules/eslint/package.json': '{"name":"eslint","version":"1.0.0"}',
  'node_modules/stylelint/package.json': '{"name":"stylelint","version":"1.0.0"}',
};

type Tree = Record<string, string>;
interface Asked { whole: string[]; only: Record<string, string[]>; styles: string[]; reason: string }
interface Answer { root: string; asked: Asked; found: string[]; tree: Tree }

/** Lints `tree` in a folder of its own, as another computer would hold it, and answers what the linters were asked, what stands, and the tree with the records of the run. */
async function lint(context: Pick<TestContext, 'after'>, tree: Tree, fresh = false): Promise<Answer> {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lint-door-')));
  context.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const all: Tree = { ...tree }, installs: Record<string, object> = {};
  // each package carries the digest of its source, as a packed one does, and the lockfile names what is installed
  for (const file of Object.keys(tree).filter((name) => /^node_modules\/(?:@starci\/)?[^/]+\/package\.json$/u.test(name))) {
    const folder = file.slice(0, -'/package.json'.length), said = JSON.parse(tree[file] as string) as { name: string; version: string };
    const source = hashText(Object.keys(tree).filter((name) => name.startsWith(`${folder}/`)).sort().map((name) => `${name}\0${tree[name] as string}`).join('\n'));
    if (said.name.startsWith('@starci/')) all[file] = JSON.stringify({ ...said, starciSource: source });
    installs[folder] = { version: said.version, integrity: `sha512-${said.name.startsWith('@starci/') ? source : said.version}` };
  }
  all['package-lock.json'] = all['node_modules/.package-lock.json'] = JSON.stringify({ lockfileVersion: 3, packages: { ...installs, 'node_modules/shared': { resolved: 'packages/shared', link: true }, 'packages/shared': { name: 'shared' } } });
  for (const [file, text] of Object.entries(all)) { fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); fs.writeFileSync(path.join(root, file), text); }
  fs.symlinkSync(path.join(root, 'packages/shared'), path.join(root, 'node_modules/shared'), 'junction');
  git(root, ['init', '-q', '-b', 'main']);

  const asked: Asked = { whole: [], only: {}, styles: [], reason: '' };
  const run: LinterRunner = async ({ cwd, pkg, args, list, only }) => {
    const side = path.basename(cwd), text = (file: string): string => fs.readFileSync(path.join(cwd, file), 'utf8');
    if (pkg === 'stylelint') {
      const { banned } = await import(pathToFileURL(path.join(root, STYLE, 'index.mjs')).href) as { banned: string };
      const files = args.filter((arg) => arg.endsWith('.css') && !arg.includes('*')), named = files.length > 0 ? files : ['apps/web/src/app/globals.css'];
      asked.styles.push(...named);
      return { results: named.map((file) => ({ source: path.join(cwd, file), warnings: text(file).includes(banned) ? [{ rule: 'x/banned', text: `holds ${banned}`, line: 1, column: 1, severity: 'error' }] : [] })) };
    }
    const rulesOf = async (prefix: string, name: string): Promise<(readonly [string, { create: (from: object) => string[] }])[]> => {
      const { rules } = await import(pathToFileURL(path.join(root, S, name, 'rules.mjs')).href) as { rules: Record<string, { create: (from: object) => string[] }> };
      return Object.entries(rules).map(([rule, body]) => [`${prefix}/${rule}`, body] as const);
    };
    const rules = [...await rulesOf('x', `eslint-canon-${side}`), ...(side === 'fe' ? await rulesOf('g', 'eslint-grammar') : [])];
    const settings = { starci: { hfs: (JSON.parse(fs.readFileSync(path.join(root, 'hfs.json'), 'utf8')) as { sides: Record<string, object> }).sides[side] } };
    const files = list === undefined ? fs.readdirSync(path.join(cwd, 'src')).filter((name) => name.endsWith('.ts')).map((name) => `src/${name}`) : [...list];
    return { results: files.map((file) => {
      const group = only?.find((entry) => entry.files.includes(file));
      if (group === undefined) asked.whole.push(`${side}/${file}`); else asked.only[`${side}/${file}`] = [...group.rules];
      const messages = rules.filter(([name]) => group === undefined || group.rules.includes(name))
        .flatMap(([name, rule]) => rule.create({ root, file, text: text(file), settings }).map((message) => ({ ruleId: name, severity: 2, message, line: 1, column: 1 })));
      return { filePath: path.join(cwd, file), messages, errorCount: messages.length, fatalErrorCount: 0, warningCount: 0 };
    }) };
  };
  const tracked = Object.keys(all).filter((file) => !file.startsWith('node_modules/') && !file.startsWith('.starcistacks/')).sort();
  const session = createDiskSession({ root, tracked, env: {}, progress: silentProgress, journalRoot: false, hfsDir: path.join(root, HFS), ...(fresh ? { full: new Set(['lint'] as const) } : {}) });
  assert.deepEqual(session.fingerprint.localReasons, []);
  const answer = await cachedLinters({ repoRoot: root, app: readRepoDeclaration(loadSlotManifest(), root), run, session });
  assert.deepEqual([answer.eslint.errors, answer.stylelint.errors], [[], []]);
  asked.reason = answer.sides.map(({ side, stats }) => `${side}: ${stats.reason}`).join('; ');
  asked.whole.sort();
  assert.deepEqual(session.flush().warnings, []);
  const cache = path.join(root, '.starcistacks'), after: Tree = Object.fromEntries(Object.entries(tree).filter(([file]) => !file.startsWith('.starcistacks/')));
  for (const file of (fs.readdirSync(cache, { recursive: true }) as string[]).filter((name) => name.endsWith('.jsonl'))) after[`.starcistacks/${file.replaceAll('\\', '/')}`] = fs.readFileSync(path.join(cache, file), 'utf8');
  const styles = answer.stylelint.results.flatMap((result) => (result.warnings as { rule: string; text: string }[]).map((warning) => `globals.css ${warning.rule} ${warning.text}`));
  return { root, asked, tree: after, found: [...answer.eslint.findings.map((finding) => `${finding.path} ${String(finding.rule)} ${finding.message}`), ...styles].sort() };
}

/** The tree with one thing changed; `null` takes a file away. */
const changed = (tree: Tree, change: Readonly<Record<string, string | null>>): Tree => Object.fromEntries(Object.entries({ ...tree, ...change }).filter((entry): entry is [string, string] => entry[1] !== null));
const edit = (file: string, from: string, to: string): Record<string, string> => { const text = APP[file] ?? ''; assert.ok(text.includes(from), `${file} holds ${from}`); return { [file]: text.replaceAll(from, to) }; };

let appRun: Promise<Tree> | undefined;
/** The tree a full run of `APP` leaves, a copy for each caller: run once by the first that asks, its folder removed with the run; a run that failed fails every caller. */
const afterFullRun = async (): Promise<Tree> => {
  appRun ??= (async () => {
    const cleanups: (() => unknown)[] = [];
    try { return (await lint({ after: (fn) => { cleanups.push(fn as () => unknown); } }, { ...APP })).tree; } finally { for (const cleanup of cleanups) await cleanup(); }
  })();
  return { ...await appRun };
};

/** One change after a full run: what it judges again, held against a run that reads no record, and the run after it, which judges nothing. */
async function play(context: TestContext, change: Readonly<Record<string, string | null>>, from?: Tree): Promise<Answer> {
  const tree = changed(from === undefined ? await afterFullRun() : (await lint(context, from)).tree, change);
  const raised = await lint(context, tree), full = await lint(context, tree, true), again = await lint(context, raised.tree);
  assert.deepEqual(raised.found, full.found, 'the records and a fresh run say the same');
  assert.deepEqual(raised.tree, full.tree, 'and leave the same records');
  assert.deepEqual([again.asked.whole, again.asked.only, again.asked.styles, again.found], [[], {}, [], full.found], 'the run after it judges nothing');
  return raised;
}
const none = (answer: Answer): void => assert.deepEqual([answer.asked.whole, answer.asked.only, answer.asked.styles], [[], {}, []], answer.asked.reason);
const files = (...rules: string[]): Record<string, string[]> => Object.fromEntries(['a', 'b', 'c', 'd'].map((name) => [`be/src/${name}.ts`, rules]));
const SIDE = ['be/src/a.ts', 'be/src/b.ts', 'be/src/c.ts', 'be/src/d.ts'];

test('a raised number, a changelog, and code of hfs and of a canon that no rule reaches judge nothing', async (context) => {
  none(await play(context, {
    ...edit(`${HFS}/package.json`, '"version":"1.0.0"', '"version":"2.0.0"'), ...edit(`${BE}/package.json`, '"version":"1.0.0"', '"version":"2.0.0"'), ...edit('package.json', '"@starci/hfs":"1.0.0"', '"@starci/hfs":"2.0.0"'),
    [`${HFS}/CHANGELOG.md`]: '2.0.0\n', ...edit(`${HFS}/runtime/scripts/lib/helper.mjs`, 'unused = 1', 'unused = 2'), ...edit(`${HFS}/lint/note.mjs`, '"judged"', '"was judged"'),
  }));
});

test('the code of one rule changed: that rule alone, and its new fault is found in files nobody touched', async (context) => {
  const answer = await play(context, edit(`${BE}/rules.mjs`, "said(context, 'ONE')", "[...said(context, 'ONE'), ...said(context, 'THREE')]"));
  assert.deepEqual([answer.asked.whole, answer.asked.only, answer.asked.styles], [[], files('x/one'), []], answer.asked.reason);
  assert.ok(answer.found.includes('be/src/c.ts x/one holds THREE'));
});

test('a rule of the Grammar lint changed: that rule alone, on the front end', async (context) => {
  const answer = await play(context, edit(`${GRAMMAR}/rules.mjs`, "'TWO')", "'THREE')"));
  assert.deepEqual([answer.asked.whole, answer.asked.only], [[], Object.fromEntries(['a', 'b', 'c'].map((name) => [`fe/src/${name}.ts`, ['g/tone']]))], answer.asked.reason);
  assert.ok(answer.found.includes('fe/src/c.ts g/tone tone TWO'));
});

test('a helper of hfs that one rule reaches: that rule alone, and its new fault is found', async (context) => {
  const answer = await play(context, edit(`${HFS}/runtime/scripts/lib/helper.mjs`, 'context.text.includes(word)', "context.text.includes(word) || context.text.includes('THREE')"));
  assert.deepEqual([answer.asked.whole, answer.asked.only], [[], files('x/two')], answer.asked.reason);
  assert.ok(answer.found.includes('be/src/c.ts x/two holds TWO'));
});

test('a rule added is run alone; a rule taken out takes its findings along and judges nothing', async (context) => {
  const rules = APP[`${BE}/rules.mjs`] as string, three = "const three = { create: (context) => said(context, 'THREE') };\n";
  const added = await play(context, { [`${BE}/rules.mjs`]: rules.replace('const slot =', `${three}const slot =`).replace('{ one, two,', '{ one, two, three,') });
  assert.deepEqual([added.asked.whole, added.asked.only], [[], files('x/three')], added.asked.reason);
  assert.ok(added.found.includes('be/src/c.ts x/three holds THREE'));
  const removed = await play(context, edit(`${BE}/rules.mjs`, '{ one, two,', '{ two,'));
  none(removed);
  assert.ok(!removed.found.some((line) => line.includes('x/one') && line.startsWith('be/')));
});

test('what the project graph is built by is asked again though no rule of it moved', async (context) => {
  const answer = await play(context, edit(`${HFS}/runtime/scripts/hfs/project-graph.mjs`, 'const found = []', "const found = [{ file: 'src/b.ts', message: 'a twin' }]"));
  assert.deepEqual(answer.asked.whole, ['be/src/b.ts'], answer.asked.reason);
  assert.ok(answer.found.includes('be/src/b.ts x/twin a twin'));
});

test('the stylesheet judge: its code judges the stylesheets and no source file', async (context) => {
  const answer = await play(context, edit(`${STYLE}/index.mjs`, '"blue"', '"red"'));
  assert.deepEqual([answer.asked.whole, answer.asked.only, answer.asked.styles], [[], {}, ['apps/web/src/app/globals.css']], answer.asked.reason);
  assert.ok(answer.found.includes('globals.css x/banned holds red'));
});

test('the parser, the linter, the code that lints and the record of a config that cannot be told judge the side whole', async (context) => {
  for (const change of [
    edit('node_modules/typescript/package.json', '"version":"1.0.0"', '"version":"2.0.0"'), edit('node_modules/eslint/package.json', '"version":"1.0.0"', '"version":"2.0.0"'),
    edit(`${HFS}/lint/run.mjs`, 'const owed = (file) => file', 'const owed = (file) => [file]'), edit(`${HFS}/lint/eslint-list.cjs`, '=> 1', '=> 2'), edit(`${HFS}/lint/bound-sys.cjs`, '=> 1', '=> 2'),
    { 'be/eslint.config.mjs': 'export default [{}]\n' }, edit(`${BE}/index.mjs`, 'projectService: true', 'projectService: true, ecmaVersion: 9'),
  ]) {
    const answer = await play(context, change);
    assert.deepEqual(answer.asked.whole.filter((file) => file.startsWith('be/')), SIDE, `${Object.keys(change).join()}: ${answer.asked.reason}`);
  }
});

test('records whose table of rules is gone are judged whole when a rule moved', async (context) => {
  const first = await lint(context, { ...APP });
  const lost = Object.fromEntries(Object.entries(first.tree).map(([file, text]) => [file, file.startsWith('.starcistacks/cache/lint/be/') ? text.split('\n').filter((line) => !line.includes('"step":"rules"')).join('\n') : text]));
  assert.notDeepEqual(lost, first.tree);
  const answer = await lint(context, changed(lost, edit(`${BE}/said.mjs`, 'holds', 'has')));
  assert.deepEqual(answer.asked.whole, SIDE, answer.asked.reason);
  assert.ok(answer.found.includes('be/src/a.ts x/one has ONE'));
});

test('the declaration of the app: the rules that ask the slot view, on the side whose view moved', async (context) => {
  const answer = await play(context, edit('hfs.json', '{"name":"api","kind":"api"}', '{"name":"api","kind":"api"},{"name":"jobs","kind":"api"}'));
  assert.deepEqual([answer.asked.whole, answer.asked.only], [[], files('x/slot')], answer.asked.reason);
  assert.ok(answer.found.includes('be/src/c.ts x/slot holds THREE'));
  none(await play(context, edit('hfs.json', '"hfs":3', '"hfs": 3')));
});

test('a manifest: a script judges nothing, where an import leads judges the files that take it', async (context) => {
  none(await play(context, edit('package.json', '"dev":"run"', '"dev":"run fast","build":"make"')));
  none(await play(context, edit('fe/package.json', '{"name":"fe"}', '{"name":"fe","dependencies":{"left":"1.0.0"}}')));
  const led = await play(context, edit('packages/shared/package.json', './src/index.ts', './src/other.ts'));
  assert.deepEqual([led.asked.whole, led.asked.only], [['be/src/d.ts'], {}], led.asked.reason);
  // the same for a folder an import names by its path: only its manifest says which file that is
  const folder: Tree = { ...APP, 'packages/plain/package.json': '{"name":"plain","types":"./one.ts"}', 'packages/plain/one.ts': 'export type Plain = string\n', 'packages/plain/two.ts': 'export type Plain = number\n', 'be/src/e.ts': 'import type { Plain } from "../../packages/plain"\nexport const e: Plain = "FIVE"\n' };
  const turned = await play(context, { 'packages/plain/package.json': '{"name":"plain","types":"./two.ts"}' }, folder);
  assert.deepEqual([turned.asked.whole, turned.asked.only], [['be/src/e.ts'], {}], turned.asked.reason);
});

test('a source beside the side that nobody touched stands: a raise judges neither its importer whole nor the rules that read every source', async (context) => {
  const rules = (APP[`${BE}/rules.mjs`] as string).replace('export const rules = {', 'const every = { create: (context) => (context.program?.getSourceFiles() ?? []).map(() => "a source") };\nexport const rules = { every,');
  const from: Tree = { ...APP, [`${BE}/rules.mjs`]: rules, 'packages/plain/one.ts': 'export type Plain = string\n', 'be/src/e.ts': 'import type { Plain } from "../../packages/plain/one"\nexport const e: Plain = "FIVE"\n' };
  const raised = await play(context, { [`${BE}/rules.mjs`]: rules.replace("said(context, 'ONE')", "said(context, 'FIVE')") }, from);
  assert.deepEqual([raised.asked.whole, new Set(Object.values(raised.asked.only).flat())], [[], new Set(['x/one'])], raised.asked.reason);
  assert.ok(raised.found.includes('be/src/e.ts x/one holds FIVE'));
  const touched = await play(context, { 'packages/plain/one.ts': 'export type Plain = number\n' }, from);
  assert.deepEqual([touched.asked.whole, touched.asked.only['be/src/a.ts']], [['be/src/e.ts'], ['x/every']], touched.asked.reason);
});

test('a new source can take the place of an index outside the side while the old file still exists', async (context) => {
  const from: Tree = { ...APP, 'packages/plain/one/index.ts': 'export type Plain = string\n', 'be/src/e.ts': 'import type { Plain } from "../../packages/plain/one"\nexport const e: Plain = "FIVE"\n' };
  const moved = await play(context, { 'packages/plain/one.ts': 'export type Plain = number\n' }, from);
  assert.deepEqual(moved.asked.whole, ['be/src/e.ts'], moved.asked.reason);
});

test('a rule whose imports cannot be followed can still read the declaration or a script', async (context) => {
  const rules = `import fs from 'node:fs';\n${APP[`${BE}/rules.mjs`] as string}`.replace('export const rules = {', `const opaque = { lazy: (name) => import(name), create: (context) => {
    const read = (name) => JSON.parse(fs.readFileSync(context.root + '/' + name, 'utf8'));
    return read('hfs.json').project === 'fixture' && !read('package.json').scripts.build ? [] : ['changed'];
  } };
  export const rules = { opaque,`);
  const from: Tree = { ...APP, [`${BE}/rules.mjs`]: rules };
  for (const change of [edit('hfs.json', '"project":"fixture"', '"project":"renamed"'), edit('package.json', '"dev":"run"', '"dev":"run","build":"make"')]) {
    const moved = await play(context, change, from);
    assert.ok(moved.found.includes('be/src/a.ts x/opaque changed'));
  }
});

test('a rule that opens files by itself is judged again when a manifest or the declaration says something else, and not for the pin of a package of ours', async (context) => {
  const rules = `import fs from 'node:fs';\n${APP[`${BE}/rules.mjs`] as string}`.replace('export const rules = {', "const opened = { create: (context) => (JSON.parse(fs.readFileSync(context.root + '/package.json', 'utf8')).scripts.build === undefined ? [] : ['a build script']) };\nconst named = { create: (context) => (JSON.parse(fs.readFileSync(context.root + '/hfs.json', 'utf8')).project === 'fixture' ? [] : ['another project']) };\nexport const rules = { opened, named,");
  const from: Tree = { ...APP, [`${BE}/rules.mjs`]: rules };
  const script = await play(context, edit('package.json', '"dev":"run"', '"dev":"run","build":"make"'), from);
  assert.deepEqual([script.asked.whole, script.asked.only], [[], files('x/opened')], script.asked.reason);
  assert.ok(script.found.includes('be/src/a.ts x/opened a build script'));
  const renamed = await play(context, edit('hfs.json', '"project":"fixture"', '"project":"renamed"'), from);
  assert.deepEqual([renamed.asked.whole, renamed.asked.only], [[], files('x/named')], renamed.asked.reason);
  assert.ok(renamed.found.includes('be/src/a.ts x/named another project'));
  assert.deepEqual((await play(context, edit('packages/shared/package.json', '{"name":"shared"', '{"name":"shared","private":true'), from)).asked.only, files('x/named', 'x/opened'));
  none(await play(context, edit('package.json', '"@starci/hfs":"1.0.0"', '"@starci/hfs":"2.0.0"'), from));
});

test('a compiler setting, in the app or in the package it extends, judges the files it rules and no other side', async (context) => {
  const own = await play(context, { 'be/tsconfig.json': '{"extends":"@starci/tsconfig/base.json","compilerOptions":{"strict":false}}' });
  assert.deepEqual([own.asked.whole, own.asked.styles], [SIDE, []], own.asked.reason);
  const shared = await play(context, edit(`${S}/tsconfig/base.json`, '"strict":true', '"strict":false'));
  assert.deepEqual(shared.asked.whole, [...SIDE, 'fe/src/a.ts', 'fe/src/b.ts', 'fe/src/c.ts'], shared.asked.reason);
  none(await play(context, edit(`${S}/tsconfig/package.json`, '"version":"1.0.0"', '"version":"2.0.0"')));
});

test('staged record probe takes only clean current index text under the unchanged lint plan', async (t) => {
  const file = 'be/src/ok.ts', good = 'export const ok = 1;\n', bad = 'export const ok = "ONE";\n';
  const { root } = await lint(t, { ...APP, [file]: good, '.gitignore': 'node_modules/\n' });
  const stage = (...names: string[]) => assert.equal(git(root, ['add', '--', ...names]).ok, true);
  assert.ok(git(root, ['branch', '-m', 'dev']).ok);
  stage('.');
  const calls: string[] = [];
  const run: LinterRunner = async ({ texts }) => {
    assert.ok(texts);
    return { results: texts.map(({ file, text }) => {
      calls.push(text);
      return { filePath: file, messages: text.includes('ONE') ? [{ ruleId: 'x/one', severity: 2, message: 'holds ONE', line: 1, column: 1 }] : [] };
    }) };
  };
  const read = (name: string) => fs.readFileSync(path.join(root, name), 'utf8');
  const write = (name: string, content: string) => fs.writeFileSync(path.join(root, name), content);
  const probe = async (branch = 'dev', chosen = file) => {
    const tracked = git(root, ['ls-files', '-z']).stdout.split('\0').filter(Boolean);
    const staged = createDiskSession({ root, tracked, env: {}, progress: silentProgress, journalRoot: false, hfsDir: path.join(root, HFS) });
    const touched = stagedTouched(root).filter((entry) => entry.file === chosen);
    assert.equal(touched.length, 1);
    const out = await ratchetFindings({ repoRoot: root, touched, branch, run, staged });
    assert.deepEqual(out.errors, []);
    return [out.fromCache, out.linted, out.findings.length];
  };
  assert.deepEqual(await probe(), [1, 0, 0], 'the real lint session cleared this exact staged file');
  assert.deepEqual(await probe(), [1, 0, 0]);
  assert.deepEqual(calls, []);
  assert.deepEqual(await probe('dev', 'be/src/a.ts'), [0, 1, 1], 'a recorded finding requires the full comparison');
  calls.length = 0;
  write(file, bad); stage(file); write(file, good);
  assert.deepEqual(await probe(), [0, 1, 1], 'the index holds a fault hidden by the worktree');
  assert.deepEqual(calls, [bad]);
  stage(file);
  assert.deepEqual(await probe('ui/other'), [0, 1, 0], 'a different judged branch');
  const lockFile = 'package-lock.json', indexFile = 'node_modules/.package-lock.json';
  const original = read(lockFile);
  const tools = JSON.parse(original) as { packages: { 'node_modules/eslint': { version: string } } };
  tools.packages['node_modules/eslint'].version = '2.0.0';
  write(lockFile, JSON.stringify(tools)); write(indexFile, JSON.stringify(tools)); stage(lockFile);
  assert.deepEqual(await probe(), [0, 1, 0], 'a changed tool in both install and lock');
  write(lockFile, original); write(indexFile, original); stage(lockFile);
  for (const [name, value] of [['be/eslint.config.mjs', 'export default [{ rules: {} }];\n'], ['be/tsconfig.json', '{"compilerOptions":{"strict":false}}'], ['packages/shared/src/index.ts', 'export type Shared = number;\n']] as const) {
    const prior = read(name);
    write(name, value); stage(name);
    assert.deepEqual(await probe(), [0, 1, 0], name);
    write(name, prior); stage(name);
  }
  const hidden = 'node_modules/.package-lock.json', lock = read(hidden);
  write(hidden, '{}');
  assert.deepEqual(await probe(), [0, 1, 0], 'install behind the lock');
  write(hidden, lock);
  assert.deepEqual(await probe(), [1, 0, 0]);
  assert.ok(git(root, ['diff', '--quiet', '--', '.starcistacks/cache']).ok, 'probe wrote no staged records');
  write(file, bad); stage(file);
  assert.deepEqual(await probe(), [0, 1, 1], 'new fault after a green run');
});
