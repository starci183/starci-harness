// What a check prints of a managed file that differs from its template: the lines an agent applies by hand, and the check writes nothing.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { bundledPresets, renderRepo } from './index.mjs';
import { nativeCommand, orchestrateWith, outcomeStep } from '../test/fixtures/orchestrate.mts';
import { git, run, scaffolded } from '../test/helpers/canonical-app.mjs';

test('the staged guard refuses a managed file that differs from its template and prints the lines to edit, and writes nothing', async (t) => {
  const root = await scaffolded(t);
  const properties = path.join(root, 'sonar-project.properties');
  const clean = await run(['check', '--staged'], { cwd: root });
  assert.equal(clean.code, 0, clean.out + clean.err);
  assert.match(clean.out, /managed files: all equal to their templates\n$/);
  const original = fs.readFileSync(properties, 'utf8');
  const wanted = /^sonar\.cpd\.exclusions=.*$/m.exec(original)?.[0] as string;
  const drifted = original.replace(wanted, 'sonar.cpd.exclusions=hand/**');
  fs.writeFileSync(properties, drifted);
  const found = await run(['check', '--staged'], { cwd: root });
  assert.equal(found.code, 1);
  assert.match(found.out, /^HFS_SONAR_CONFIG sonar-project\.properties differs from its template; apply the diff \(harness contexts\/work\/package\.md\)$/m);
  assert.ok(found.out.includes(`\n      -sonar.cpd.exclusions=hand/**\n      +${wanted}\n`), found.out);
  assert.equal(fs.readFileSync(properties, 'utf8'), drifted, 'the check writes nothing');
});

/** The scaffolded app is not installed: its codegen is answered, every other child runs. */
const withoutCodegen = orchestrateWith((step) => (step.command === 'npm run' ? Promise.resolve(outcomeStep(step.id, { status: 0, signal: null, stdout: '', stderr: '' })) : nativeCommand(step)));

/** What a check printed under the finding of a managed file, with its indent taken off: the diff, or the whole text of a missing one. */
const shownFor = (out: string, file: string): string | undefined => {
  const lines = out.split('\n');
  const missing = lines.findIndex((line) => line.endsWith(` ${file} is missing; create it with the text below`));
  const start = missing < 0 ? lines.indexOf(`      --- a/${file}`) : missing + 1;
  if (start < 0) return undefined;
  const end = lines.findIndex((line, index) => index > start && !line.startsWith('      '));
  return `${lines.slice(start, end).map((line) => line.slice(6)).join('\n')}\n`;
};

test('from the printed text alone every managed file of an app is made right: the diffs apply as they stand, and a missing file is its text', async (t) => {
  const root = await scaffolded(t);
  const { targets } = await renderRepo(root, { presets: bundledPresets() });
  const whole = targets.filter((target) => target.mode === 'file' && target.content.split('\n').length > 8);
  const removed = new Set(whole.filter((_, index) => index % 5 === 0).map((target) => target.path));
  assert.ok(whole.length > 40 && removed.size > 8, 'more files than a group of findings lists');
  const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8');
  const right = new Map(whole.map((target) => [target.path, read(target.path)]));
  for (const { path: file } of whole) {
    if (removed.has(file)) { fs.rmSync(path.join(root, file)); continue; }
    const lines = (right.get(file) as string).split('\n');
    lines.splice(-2, 0, 'one line too many');
    lines.splice(Math.floor(lines.length / 2), 1);
    lines[0] = `${lines[0]} by hand`;
    fs.writeFileSync(path.join(root, file), lines.join('\n'));
  }
  const staged = await run(['check', '--staged'], { cwd: root });
  assert.equal(staged.code, 1, staged.err);
  const full = await run(['check', '--gate', 'hfs', '--env', 'local'], { cwd: root, presets: bundledPresets(), orchestrate: withoutCodegen });
  assert.equal(full.code, 1, full.err);
  for (const { path: file } of whole) {
    const shown = shownFor(staged.out, file);
    assert.ok(shown !== undefined, `${file} is not shown`);
    assert.equal(shownFor(full.out, file), shown, `the full check shows ${file} whole`);
    if (removed.has(file)) { fs.writeFileSync(path.join(root, file), shown); continue; }
    fs.writeFileSync(path.join(root, 'by-hand.patch'), shown);
    git(root, '-c', 'core.autocrlf=false', 'apply', 'by-hand.patch');
  }
  for (const [file, text] of right) assert.equal(read(file), text, file);
  const clean = await run(['check', '--staged'], { cwd: root });
  assert.equal(clean.code, 0, clean.out);
});
