// The lint of an app (lint/run.mts): every file on every run in several children of one size, the named files alone, and no verdict where a file was not judged.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PART_FILES, lintRepository, partsOf, runLinter, type LinterRunner, type LinterSpec } from './run.mjs';
import type { HeavyNodeRequest } from '../runtime/scripts/api/node/run-node.mjs';
import { lintApp } from '../test/fixtures/lint-app.mts';
import { nativeTestNode } from '../test/fixtures/heavy-node.mts';
import { mkdtemp } from '../test/helpers/tmpdir.mjs';

/** Answers every file clean and notes what was asked. */
const clean = (specs: LinterSpec[]): LinterRunner => async (spec) => {
  specs.push(spec);
  return { results: spec.linter === 'stylelint' ? [] : spec.files.map((file) => ({ filePath: path.join(spec.cwd, file), messages: [] })) };
};
const many = Object.fromEntries(Array.from({ length: PART_FILES + 1 }, (_, at) => [`be/src/many/f${String(at)}.ts`, 'export {};\n']));

test('a whole run judges every selected file once, in parts of about one size, whatever was judged before', async (t) => {
  const root = lintApp(t, { ...many, 'be/src/__generated__/made.ts': 'export {};\n' });
  for (const again of [1, 2]) {
    const specs: LinterSpec[] = [];
    const { eslint, stylelint } = await lintRepository({ repoRoot: root, run: clean(specs) });
    assert.deepEqual([eslint.errors, stylelint.errors], [[], []], `run ${String(again)}`);
    const back = specs.filter((spec) => path.basename(spec.cwd) === 'be').map((spec) => spec.files);
    assert.equal(back.length, 2);
    assert.equal(new Set(back.flat()).size, PART_FILES + 3, 'the sources of the app and nothing generated');
    assert.ok(Math.abs((back[0]?.length ?? 0) - (back[1]?.length ?? 0)) <= 1);
  }
});

test('named files are judged alone, those the config selects', async (t) => {
  const root = lintApp(t, { 'be/src/a.ts': 'export {};\n', 'be/src/b.ts': 'export {};\n', 'fe/src/theme.css': '' });
  const specs: LinterSpec[] = [];
  const { eslint } = await lintRepository({ repoRoot: root, files: ['be/src/a.ts', 'be/tool.ts', 'README.md'], run: clean(specs) });
  assert.deepEqual(specs.map(({ linter, files }) => [linter, files]), [['eslint', ['src/a.ts']]]);
  assert.deepEqual(eslint.raw.map((result) => path.basename(result.filePath)), ['a.ts']);
});

test('a file without a result, an answer nobody asked for and a suppressed finding are errors of the run', async (t) => {
  const root = lintApp(t, { 'be/src/a.ts': 'export {};\n', 'be/src/b.ts': 'export {};\n' });
  const answer = (results: unknown[]): LinterRunner => async () => ({ results });
  const errorsOf = async (run: LinterRunner): Promise<string> => (await lintRepository({ repoRoot: root, side: 'be', files: ['be/src/a.ts', 'be/src/b.ts'], run })).eslint.errors.join('\n');
  const at = (file: string): string => path.join(root, 'be', file);
  assert.match(await errorsOf(answer([{ filePath: at('src/a.ts'), messages: [] }])), /no result for these files: src\/b\.ts/u);
  assert.match(await errorsOf(answer(['a.ts', 'b.ts', 'c.ts'].map((file) => ({ filePath: at(`src/${file}`), messages: [] })))), /not asked for, or one file twice/u);
  assert.match(await errorsOf(answer(['a.ts', 'b.ts'].map((file) => ({ filePath: at(`src/${file}`), messages: [], suppressedMessages: [{ message: 'hidden' }] })))), /suppressed findings/u);
});

test('a child that ended without a verdict is an error of its side, and the other side is judged', async (t) => {
  const root = lintApp(t, {});
  const specs: LinterSpec[] = [];
  const { eslint } = await lintRepository({ repoRoot: root, run: async (spec) => {
    if (path.basename(spec.cwd) === 'be') throw Object.assign(new Error('it was killed'), { code: 'HFS_NODE_INCOMPLETE' });
    return clean(specs)(spec);
  } });
  assert.deepEqual(eslint.errors, ['eslint did not complete in be/: it was killed']);
  assert.deepEqual(specs.map(({ linter, cwd }) => `${linter} ${path.basename(cwd)}`), ['stylelint fe']);
});

test('files are dealt out in turn', () => {
  assert.deepEqual(partsOf(['a', 'b', 'c', 'd', 'e'], 2), [['a', 'd'], ['b', 'e'], ['c']]);
  assert.deepEqual(partsOf([]), []);
});

/** A folder whose ESLint is this package's own. */
function side(t: Parameters<typeof mkdtemp>[0]): string {
  const cwd = mkdtemp(t, 'hfs-lint-list-');
  fs.symlinkSync(path.join(import.meta.dirname, '..', 'node_modules'), path.join(cwd, 'node_modules'), 'junction');
  t.after(() => fs.unlinkSync(path.join(cwd, 'node_modules')));
  fs.writeFileSync(path.join(cwd, 'package.json'), '{"name":"side","private":true}');
  fs.writeFileSync(path.join(cwd, 'eslint.config.mjs'), "export default [{ files: ['**/*.js'], rules: { 'no-debugger': 'error' } }];\n");
  return cwd;
}

test('the list runner lints the named files, or texts in their place, with the ESLint of the app', async (t) => {
  const cwd = side(t);
  fs.writeFileSync(path.join(cwd, 'bad one.js'), 'debugger;\n');
  fs.writeFileSync(path.join(cwd, 'unlisted.js'), 'debugger;\n');
  const asked: HeavyNodeRequest[] = [];
  const execute = (request: HeavyNodeRequest): ReturnType<typeof nativeTestNode> => { asked.push(request); return nativeTestNode(request); };
  const rules = (results: readonly { filePath: string; messages: { ruleId: string }[] }[] = []): unknown[] => results.map((result) => [path.basename(result.filePath), result.messages.map((message) => message.ruleId)]);
  const listed = await runLinter({ linter: 'eslint', cwd, files: ['bad one.js'] }, execute);
  assert.deepEqual([listed.error, rules(listed.results as never)], [undefined, [['bad one.js', ['no-debugger']]]]);
  assert.equal(asked[0]?.args.some((arg) => arg.includes('bad one')), false, 'no path stands on the command line');
  const texts = await runLinter({ linter: 'eslint', cwd, files: [], texts: [{ file: 'bad one.js', text: 'void 0;\n' }, { file: 'bad one.js', text: 'debugger;\n' }] }, execute);
  assert.deepEqual(rules(texts.results as never), [['bad one.js', []], ['bad one.js', ['no-debugger']]]);
  assert.ok((await runLinter({ linter: 'eslint', cwd, files: ['gone.js'] }, execute)).error);
});

test('stylelint exit 2 with warnings are findings; a fatal exit and a report that does not read never are', async (t) => {
  const cwd = mkdtemp(t, 'hfs-lint-style-');
  fs.mkdirSync(path.join(cwd, 'node_modules', 'stylelint'), { recursive: true });
  fs.writeFileSync(path.join(cwd, 'package.json'), '{}');
  fs.writeFileSync(path.join(cwd, 'node_modules', 'stylelint', 'package.json'), JSON.stringify({ name: 'stylelint', bin: 'cli.mjs' }));
  const results = [{ source: path.join(cwd, 'app.css'), warnings: [{ rule: 'color-no-invalid-hex', text: 'invalid color', severity: 'error', line: 1, column: 1 }] }];
  const run = (status: number, stderr = JSON.stringify(results)): ReturnType<LinterRunner> => runLinter({ linter: 'stylelint', cwd, files: ['**/*.css'] }, async () => ({ status, stderr, stdout: '', signal: null }));
  assert.deepEqual(await run(2), { results });
  for (const status of [1, 64, 78]) assert.ok((await run(status)).error);
  for (const malformed of ['invalid', '{}', '[]', '[{"warnings":[]}]']) assert.ok((await run(2, malformed)).error);
});
