// The `--sonar` family: the predictions come from the merged coverage and the changed lines, every one is labelled as a prediction, and none passes or fails a run.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { newCodeSince, runSonarForApp } from './app-families.mjs';
import { createFakeSession } from './fake-session.mjs';
import {
  PREDICTION, changedLinesFromDiff, formatPredictions, gitRunner, lineCoverageOf, predict, RATCHET, readCodecovTargets, readSonarGate, runQualityFamily,
} from './quality-predictions.mjs';
import type { QualityInputs } from './quality-predictions.mjs';

const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/u, '$1'));
const GATE = fs.readFileSync(path.join(here, '..', 'runtime', 'knowledge', 'sonar-gate.yaml'), 'utf8');
const CODECOV = 'codecov:\n  require_ci_to_pass: true\ncoverage:\n  status:\n    project:\n      default:\n        target: 90%\n        threshold: 0%\n    patch:\n      default:\n        target: 95%\n        threshold: 0%\n';
const PROPERTIES = 'sonar.projectKey=app\nsonar.sources=be/src\nsonar.exclusions=**/*.spec.ts\nsonar.coverage.exclusions=be/src/features/**\nsonar.host.url=http://localhost:9000\n';

/** The lcov of one source, relative to the back end: lines 1..n instrumented, those in `covered` covered. */
const lcovOf = (source: string, lines: number, covered: readonly number[]): string => `SF:${source}\n${Array.from({ length: lines }, (_, i) => `DA:${String(i + 1)},${covered.includes(i + 1) ? '2' : '0'}\n`).join('')}end_of_record\n`;

test('the gate and the targets are read from their owners', () => {
  const gate = readSonarGate(GATE);
  assert.deepEqual(gate, { coverageMinPercent: 80, duplicationMaxPercent: 3 });
  assert.deepEqual(readCodecovTargets(CODECOV), { project: 90, patch: 95 });
  assert.throws(() => readCodecovTargets('coverage: {}\n'), /codecov\.yml is not declared at coverage\.status\.project\.default\.target/u);
});

test('changed lines come from a zero-context diff: added and changed lines per file, none for a deleted file or a pure deletion', () => {
  const diff = [
    'diff --git a/be/src/a.ts b/be/src/a.ts', '--- a/be/src/a.ts', '+++ b/be/src/a.ts', '@@ -3 +3,2 @@', '-old', '+new', '+newer', '@@ -10,2 +11,0 @@', '-gone', '-gone too',
    'diff --git a/be/src/b.ts b/be/src/b.ts', '--- a/be/src/b.ts', '+++ /dev/null', '@@ -1,3 +0,0 @@',
    'diff --git a/be/src/c.ts b/be/src/c.ts', '--- /dev/null', '+++ b/be/src/c.ts', '@@ -0,0 +1,2 @@', '+x', '+y', '',
  ].join('\n');
  assert.deepEqual(changedLinesFromDiff(diff), { 'be/src/a.ts': [3, 4], 'be/src/c.ts': [1, 2] });
});

test('new code counts tracked edits', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'quality-diff-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const git = gitRunner(root);
  assert.notEqual(git(['init', '-b', 'main']), undefined);
  fs.writeFileSync(path.join(root, '.gitignore'), 'ignored.ts\n');
  git(['add', '.gitignore']);
  assert.notEqual(git(['-c', 'user.name=Fixture', '-c', 'user.email=test@example.invalid', 'commit', '-m', 'Base']), undefined);
  fs.writeFileSync(path.join(root, 'ignored.ts'), 'ignored\n');
  fs.writeFileSync(path.join(root, 'first.ts'), 'a\r\nb\r\n');
  fs.writeFileSync(path.join(root, 'second.ts'), 'last line');
  const expected = { 'first.ts': [1, 2], 'second.ts': [1] };
  assert.deepEqual(newCodeSince(root), {});
  assert.notEqual(git(['add', 'first.ts', 'second.ts']), undefined);
  assert.deepEqual(newCodeSince(root), expected);
});
  fs.writeFileSync(path.join(folder, 'src.jsonl'), '{}\n');
  assert.deepEqual(newCodeSince(root), expected);
  assert.notEqual(git(['add', '.']), undefined);
  assert.deepEqual(newCodeSince(root), expected);
});

test('Sonar and Codecov use the managed coverage scope while duplication has separate exclusions', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'quality-scope-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.writeFileSync(path.join(root, 'sonar-project.properties'), PROPERTIES + 'sonar.cpd.exclusions=**/*.service.ts\n');
  fs.writeFileSync(path.join(root, 'codecov.yml'), CODECOV);
  const session = createFakeSession();
  const port = 'be/src/features/time.port.ts';
  const source = 'be/src/time.service.ts';
  const lcov = path.join(root, 'lcov.info');
  fs.writeFileSync(lcov, lcovOf('src/features/time.port.ts', 2, [1]) + lcovOf('src/time.service.ts', 1, [1]));
  const changed = { [port]: [1, 2], [source]: [1], 'be/src/a.spec.ts': [1], 'other/file.ts': [1] };
  const result = runSonarForApp(session, { repoRoot: root, lcov, changed });
  assert.deepEqual(result?.predictions.map((item) => item.value), [100, 0, 100]);
  assert.equal(result?.predictions[1]?.basis, '0 of 2 changed lines');
});

const inputs = (over: Partial<QualityInputs> = {}): QualityInputs => ({
  changed: { 'be/src/a.service.ts': [1, 2, 3, 4, 9], 'be/src/b.ts': [1, 2] },
  coverage: lineCoverageOf(lcovOf('src/a.service.ts', 6, [1, 2, 3, 5])),
  clones: [{ path: 'be/src/b.ts', startLine: 2, endLine: 8 }, { path: 'be/src/a.service.ts', startLine: 4, endLine: 4 }],
  gate: { coverageMinPercent: 80, duplicationMaxPercent: 3 },
  targets: { project: 90, patch: 95 },
  measured: (file) => file.endsWith('.service.ts'),
  ...over,
});

test('the project target `auto` is the ratchet: read as such; `auto` on the patch is refused', () => {
  // The managed codecov.yml of a fresh scaffold (templates/app/quality-config/codecov.yml): project `target: auto`, threshold 0; the patch a number.
  const ratchet = ['coverage:', '  status:', '    project:', '      default:', '        target: auto', '        threshold: 0%', '    patch:', '      default:', '        target: 80%', ''].join('\n');
  assert.deepEqual(readCodecovTargets(ratchet), { project: RATCHET, patch: 80 });
  assert.deepEqual(readCodecovTargets(ratchet.replace('target: auto', 'target: AUTO')), { project: RATCHET, patch: 80 });
  assert.throws(() => readCodecovTargets(ratchet.replace('target: 80%', 'target: auto')), /codecov\.yml is not declared at coverage\.status\.patch\.default\.target/u);
  assert.throws(() => readCodecovTargets(ratchet.replace('target: auto', 'target: soon')), /coverage\.status\.project\.default\.target/u);
  const template = fs.readFileSync(path.join(here, '..', 'templates', 'app', 'quality-config', 'codecov.yml'), 'utf8').replace(/\{\{codecovPatch\}\}/gu, '80').replace(/^\{\{\w+\}\}$/gmu, '');
  assert.equal(readCodecovTargets(template).project, RATCHET, 'the scaffold template reads');
});

test('line coverage is read from the merged report, by app-relative source; a root package lies beside the back end', () => {
  assert.deepEqual(lineCoverageOf(lcovOf('src/x.ts', 4, [1, 3]) + lcovOf('../packages/p/src/y.ts', 1, [])), {
    'be/src/x.ts': { instrumented: [1, 2, 3, 4], covered: [1, 3] }, 'packages/p/src/y.ts': { instrumented: [1], covered: [] },
  });
});

test('the predictions: new-code coverage and duplication, and patch coverage', () => {
  const byMetric = Object.fromEntries(predict(inputs()).map((prediction) => [`${prediction.provider} ${prediction.metric}`, prediction]));
  // a.service.ts changed lines 1,2,3,4,9: line 9 is not instrumented; 1,2,3 are covered, 4 is not. b.ts is outside the measured scope.
  assert.equal(byMetric['sonar new-code coverage']?.value, 75);
  assert.equal(byMetric['sonar new-code coverage']?.basis, '3 of 4 coverable changed lines');
  assert.equal(byMetric['codecov patch coverage']?.value, 75);
  // duplication over the analysed changed lines: a.service.ts 5 lines (line 4 in a clone), b.ts 2 lines (line 2 in a clone) = 2 of 7.
  assert.equal(byMetric['sonar new-code duplication']?.value, 28.57);
  assert.equal(byMetric['sonar new-code duplication']?.target, '<= 3%');
});

test('every prediction is labelled a prediction, says it is not the server\'s result, and no verdict exists to fail a run', () => {
  const predictions = predict(inputs());
  assert.ok(predictions.every((prediction) => prediction.label === PREDICTION));
  for (const line of formatPredictions(predictions)) assert.match(line, /\[prediction from the local run, not the server's result; the server holds it to .+\]$/u);
  assert.ok(predictions.every((prediction) => !('ok' in prediction) && !('passed' in prediction)));
  const below = predict(inputs({ changed: { 'be/src/a.service.ts': [4, 6] }, coverage: lineCoverageOf(lcovOf('src/a.service.ts', 6, [])) }));
  assert.equal(below[0]?.value, 0, 'far below the gate, and still only a number with its target beside it');
  assert.equal(formatPredictions(below)[0], "sonar: new-code coverage 0% (0 of 2 coverable changed lines) [prediction from the local run, not the server's result; the server holds it to >= 80%]");
});

test('nothing measurable is said so', () => {
  const none = predict(inputs({ changed: { 'docs/readme.md': [1] } }));
  const values = Object.fromEntries(none.map((prediction) => [prediction.metric, prediction.value]));
  assert.deepEqual(values, { 'new-code coverage': undefined, 'new-code duplication': 0, 'patch coverage': undefined });
  assert.match(formatPredictions(none)[0] ?? '', /new-code coverage not measurable/u);
});

test('the family predicts from this run\'s coverage and reports no finding', () => {
  const session = createFakeSession();
  const result = runQualityFamily({
    session, sources: { sonarGateYaml: GATE, codecovYaml: CODECOV }, changed: { 'be/src/a.service.ts': [1, 2, 3, 4] }, clones: [], coverage: lineCoverageOf(lcovOf('src/a.service.ts', 4, [1, 2, 3, 4])),
    measured: (file) => file.endsWith('.service.ts'),
  });
  assert.equal(result.predictions[0]?.value, 100);
  assert.equal(result.lines.length, 3);
  assert.equal(session.reports[0]?.family, 'sonar');
  assert.equal(session.reports[0]?.findings, 0);
});
