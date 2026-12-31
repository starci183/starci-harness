// Every code the structure check can report has its entry in modules/core/failure-codes.yaml. A code without one makes the check refuse
// at the end of its run, and every finding of that run is lost, so the hole must show here and never first in an app.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ALL_CHECK_CODES, readWhy } from './check.mjs';
import { COMPONENT_TIER_RULE_IDS } from './architecture/component-tiers.mjs';

const HERE = import.meta.dirname;
/** A code as a rule reports it: `report('CODE'`, `ruleId: 'CODE'`. */
const REPORTED = /(?:\breport\(\s*|\bruleId:\s*)'(?<code>[A-Z]+(?:_[A-Z0-9]+)+)'/gu;

/** The sources of the machine and of the rules, the specs and the declarations left out. */
const sources = (): string[] => ['architecture', 'rules'].flatMap((folder) => fs.readdirSync(path.join(HERE, folder), { recursive: true, encoding: 'utf8' })
  .filter((file) => file.endsWith('.mts') && !file.endsWith('.spec.mts') && !file.endsWith('.d.mts')).map((file) => path.join(HERE, folder, file)));

const lacking = (codes: Iterable<string>): string[] => [...new Set(codes)].filter((code) => {
  try { readWhy(undefined, [code]); return false; } catch { return true; }
});

test('every code the check declares has its entry in the failure-code catalogue', () => {
  assert.deepEqual(lacking([...ALL_CHECK_CODES, ...COMPONENT_TIER_RULE_IDS]), []);
});

test('every code a rule names where it reports has its entry in the failure-code catalogue', () => {
  const reported = sources().flatMap((file) => [...fs.readFileSync(file, 'utf8').matchAll(REPORTED)].map((match) => match.groups?.code ?? ''));
  assert.ok(reported.length > 100, `the scan found ${reported.length} reports: the pattern no longer reads the rules`);
  assert.deepEqual(lacking(reported), []);
});
