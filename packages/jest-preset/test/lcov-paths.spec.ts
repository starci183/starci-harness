// The lcov paths Sonar resolves. SonarJS sanitizes each `SF:` path (backslashes to slashes, `..` resolved) and finds the file by the tail of that path; a root
// package seen from the back end (`..\packages\x.ts` on Windows, `../packages/x.ts` on Linux) sanitizes to nothing, is never matched, and the whole file reads
// uncovered in Sonar while the lcov itself says 100. Every writer of the preset (the unit run, the shard merge) goes through one report, so
// the records are proven there: forward slashes, no climbing segment, one record per file.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { mergeCoverage }: typeof import('../src/merge.ts') = require('../dist/merge.js');

const BACKSLASH = String.fromCharCode(92);
const statement = { start: { line: 1, column: 0 }, end: { line: 1, column: 10 } };
const covered = (file: string): object => ({ path: file, statementMap: { 0: statement }, s: { 0: 1 }, fnMap: {}, f: {}, branchMap: {}, b: {} });

/** What SonarJS makes of an lcov path before it looks the file up (`PathUtils.sanitize`: unix separators, `.` and `..` resolved, null when it climbs out). */
function sonarSanitized(source: string): string | null {
  const normal = path.posix.normalize(source.replaceAll(BACKSLASH, '/'));
  return normal.startsWith('../') || normal === '..' ? null : normal;
}

test('a root package seen from the back end is written with forward slashes and no climbing segment, so Sonar resolves it', () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'preset-lcov-paths-')));
  const before = process.cwd();
  try {
    const be = path.join(root, 'be');
    const out = path.join(be, 'coverage');
    const shard = path.join(root, 'shard', 'coverage-final.json');
    fs.mkdirSync(path.dirname(shard), { recursive: true });
    fs.mkdirSync(be);
    const files = [path.join(be, 'src/modules/domain/a/a.service.ts'), path.join(root, 'packages/ui-kit/src/x.ts')];
    fs.writeFileSync(shard, JSON.stringify(Object.fromEntries(files.map((file) => [file, covered(file)]))));
    process.chdir(be);
    mergeCoverage({ inputs: [shard], outDir: out });
    const sources = fs.readFileSync(path.join(out, 'lcov.info'), 'utf8').split(/\r?\n/u).filter((line) => line.startsWith('SF:')).map((line) => line.slice(3));
    assert.deepEqual(sources.sort(), ['packages/ui-kit/src/x.ts', 'src/modules/domain/a/a.service.ts']);
    for (const source of sources) {
      assert.ok(!source.includes(BACKSLASH), `${source} has no backslash`);
      assert.notEqual(sonarSanitized(source), null, `${source} survives Sonar's sanitizing`);
    }
  } finally {
    process.chdir(before);
    fs.rmSync(root, { recursive: true, force: true });
  }
});
