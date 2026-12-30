// Every TypeScript template the harness ships is held to the two source laws the canons enforce on an app, so no template can carry a finding again:
// `explicit-export-surface` (an exported declaration states its type, judged by the one classifier the lint cache and the explicit-export-surface rule read) and `fe-directive-first`
// (a "use client" or "use server" directive is the first statement of its module). A `.tpl` is rendered the way the scaffolders fill it: a
// placeholder that stands for a name becomes an identifier, a placeholder that stands for a whole line is dropped. The front-end units
// (`fe/units/**`) are filled by structure (shapes, tabs, forms), so they are rendered by their generators and linted with the canons in
// fe-unit-shape-slot.heavy.spec.mts, which this spec requires to exist and to name every unit directory.
import { before, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import tsParser from '@typescript-eslint/parser';
import { Linter } from 'eslint';
import { declarationSurface } from '../runtime/scripts/lib/declaration-surface.mjs';
import { TEMPLATES_DIR } from './index.mjs';
import { rules as surfaceRules } from '../../eslint-canon-fe/src/code/explicit-surface.ts';
import { rules as directiveRules } from '../../eslint-canon-fe/src/boundary/directive-first.ts';

const SOURCE = /\.(?:tsx?|mts|cts)(?:\.tpl)?$/;
const DECLARATION = /\.d\.[cm]?ts$/;
const UNITS = 'fe/units/';

const walk = (folder: string): string[] =>
  fs.readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(folder, entry.name);
    return entry.isDirectory() ? walk(file) : SOURCE.test(entry.name) && !DECLARATION.test(entry.name) ? [file] : [];
  });

/** The text a scaffolder writes, with each placeholder standing for a name made an identifier and each line-wide placeholder dropped. */
const rendered = (text: string): string =>
  text
    .replace(/^[ \t]*\{\{[^{}\n]*\}\}[ \t]*\r?\n/gm, '')
    .replace(/\{\{[#/^>!][^}]*\}\}/g, '')
    .replace(/\{\{[A-Za-z0-9_.]+\}\}/g, 'Sample')
    .replace(/@@[A-Za-z0-9]+@@/g, 'Sample');

/** The lines a template keeps on a condition (`render` of managed/index.mts), and the ways an app can answer it: each way is judged, for the lines of two of them are no module. */
const BLOCK = /^[ \t]*(?:\/\/ )?\{\{#([A-Za-z]\w*)\}\}[ \t]*\n([\s\S]*?)^[ \t]*(?:\/\/ )?\{\{\/\1\}\}[ \t]*(?:\n|$)/gm;
const WAYS: Readonly<Record<string, readonly string[]>> = { signUpMail: ['signUpMail', 'signUpDirect'], signUpDirect: ['signUpMail', 'signUpDirect'] };

/** The text of a template in each way its conditions can be answered, with the name of the way; one text when it has no condition. */
const variants = (relative: string, text: string): { relative: string; text: string }[] => {
  const keys = [...text.matchAll(BLOCK)].map((match) => match[1] as string);
  const first = keys[0];
  if (first === undefined) return [{ relative, text }];
  const ways = WAYS[first];
  assert.ok(ways !== undefined && keys.every((key) => ways.includes(key)), `${relative} opens a condition this spec knows no ways of: ${keys.join(', ')}`);
  return ways.map((way) => ({ relative: `${relative} (${way})`, text: text.replace(BLOCK, (_: string, key: string, body: string) => (key === way ? body : '')) }));
};

/** A tool config at the root of an app (`next.config.ts`) is outside the lint scope of the canons, which judge `src/`. */
const isRootConfig = (relative: string): boolean => /\.config\.ts$/.test(relative) && !relative.includes('/src/');

/** Every template outside the generated front-end units, rendered once and shared by the assertions. */
const templates: { relative: string; text: string; kind: string }[] = [];
before(() => {
  for (const file of walk(TEMPLATES_DIR)) {
    const relative = path.relative(TEMPLATES_DIR, file).split(path.sep).join('/');
    const kind = /x(?:\.tpl)?$/.test(relative) ? 'template.tsx' : 'template.ts';
    for (const variant of variants(relative, fs.readFileSync(file, 'utf8').replaceAll('\r\n', '\n'))) templates.push({ relative: variant.relative, text: rendered(variant.text), kind });
  }
});
const judged = () => templates.filter(({ relative }) => !relative.startsWith(UNITS) && !isRootConfig(relative));

/** The directive strings of a module that sit below another statement. */
function misplacedDirectives(source: ts.SourceFile): string[] {
  const found: string[] = [];
  let prologue = true;
  for (const statement of source.statements) {
    const directive = ts.isExpressionStatement(statement) && ts.isStringLiteral(statement.expression) ? statement.expression.text : null;
    if (directive === null) prologue = false;
    else if (!prologue && (directive === 'use client' || directive === 'use server')) found.push(directive);
  }
  return found;
}

test('the templates are found', () => {
  assert.ok(templates.length > 300, `${templates.length} TypeScript templates`);
});

test('`explicit-export-surface`: no template exports a type the declaration emit cannot write', () => {
  const findings: string[] = [];
  for (const { relative, text, kind } of judged()) {
    const surface = declarationSurface(ts, kind, text);
    assert.ok(surface, 'the compiler has transpileDeclaration');
    for (const problem of surface.problems) findings.push(`${relative}:${text.slice(0, problem.start).split('\n').length} ${problem.name} (${problem.annotate}: ${problem.reason})`);
  }
  assert.deepEqual(findings, []);
});

test('`explicit-export-surface` and `fe-directive-first`: the canon rules, run in one process over every rendered template, report nothing', () => {
  const linter = new Linter();
  const config = [{
    files: ['**/*.{ts,tsx}'],
    languageOptions: { parser: tsParser, ecmaVersion: 2022, sourceType: 'module', parserOptions: { ecmaFeatures: { jsx: true } } },
    plugins: { starci: { rules: { ...surfaceRules, ...directiveRules } } },
    rules: { 'starci/explicit-export-surface': 'error', 'starci/directive-first': 'error' },
  }] as unknown as Linter.Config[];
  const reported: string[] = [];
  for (const { relative, text, kind } of judged()) {
    for (const message of linter.verify(text, config, { filename: `sample/${kind}` })) {
      reported.push(`${relative}:${message.line} ${message.ruleId ?? 'parse'} ${message.message.slice(0, 90)}`);
    }
  }
  assert.deepEqual(reported, []);
});

test('`explicit-export-surface`: the front-end units are judged by their generators in fe-unit-shape-slot.heavy.spec.mts', () => {
  const generated = fs.readFileSync(new URL('../scaffold/fe-unit-shape-slot.heavy.spec.mts', import.meta.url), 'utf8');
  const kinds = new Set(templates.filter(({ relative }) => relative.startsWith(UNITS)).map(({ relative }) => relative.slice(UNITS.length).split('/')[0]));
  assert.ok(kinds.size > 0);
  for (const kind of kinds) assert.match(generated, new RegExp(`\\b${kind === 'frame' ? 'frame' : kind}\\b`), `${kind} units are added and linted there`);
});

test('`fe-directive-first`: no template places a module directive below another statement', () => {
  const misplaced: string[] = [];
  for (const { relative, text } of templates) {
    if (!/use (?:client|server)/.test(text)) continue;
    const source = ts.createSourceFile(relative, text, ts.ScriptTarget.Latest, true, /x(?:\.tpl)?$/.test(relative) ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    for (const directive of misplacedDirectives(source)) misplaced.push(`${relative}: "${directive}"`);
  }
  assert.deepEqual(misplaced, []);
});
