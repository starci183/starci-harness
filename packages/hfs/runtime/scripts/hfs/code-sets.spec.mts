// The three places that hold a code say the same: the code that raises it, modules/core/failure-codes.yaml with its words, and the rule of catalog/rule that owns it. A code without words
// makes the check refuse at the end of its run, and every finding of that run is lost; words or a rule without a code that raises it tell of a check that is not there.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { parseYaml } from '../../engine/yaml.mjs';
import { ALL_CHECK_CODES, FAILURE_CODES_FILE } from './check.mjs';
import { loadRuleCatalog } from './rule-catalog.mjs';

const PACKAGE = path.resolve(import.meta.dirname, '../../..');
const NOT_SOURCE = /^(?:node_modules|catalog|templates|test|dist|coverage)[\\/]|\.spec\.mts$|\.d\.mts$/u;
/** A code as a rule reports it: `report('CODE'`, `ruleId: 'CODE'`. */
const REPORTED = /(?:\breport\(\s*|\bruleId:\s*)'([A-Z]+(?:_[A-Z0-9]+)+)'/gu;

/** The source of the package without its comments: a code only a comment names is raised by nothing. */
const source = fs.readdirSync(PACKAGE, { recursive: true, encoding: 'utf8' })
  .filter((file) => /\.[mc]ts$/u.test(file) && !NOT_SOURCE.test(file) && !file.includes('node_modules'))
  .map((file) => fs.readFileSync(path.join(PACKAGE, file), 'utf8').replaceAll(/^\s*\/\/.*$/gmu, '').replaceAll(/^\s*\/\*[\s\S]*?\*\/\s*$/gmu, '')).join('\n');
const named = new Set(source.match(/(?<![A-Z0-9_])[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+(?![A-Z0-9_])/gu));
const worded = new Set(Object.keys(parseYaml(fs.readFileSync(path.join(PACKAGE, 'runtime', FAILURE_CODES_FILE), 'utf8')) as Record<string, unknown>));
const ruled = loadRuleCatalog().rules.flatMap((rule) => rule.codes);
const missing = (codes: Iterable<string>, from: ReadonlySet<string>): string[] => [...new Set(codes)].filter((code) => !from.has(code));

test('every code the check declares, reports or a rule owns has its words', () => {
  const reported = [...source.matchAll(REPORTED)].map((match) => match[1] ?? '');
  assert.ok(reported.length > 50, `the scan found ${String(reported.length)} reports: the pattern no longer reads the rules`);
  assert.deepEqual(missing([...ALL_CHECK_CODES, ...reported, ...ruled], worded), []);
});

test('every code with words, and every code a rule owns, is raised by the code', () => {
  assert.deepEqual(missing([...worded, ...ruled], named), []);
});
