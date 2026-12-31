// rule-catalog.mjs - the parsed and validated HFS rule catalog.
import type { Parsed, SlotManifest } from './manifest-shape.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { skillRoot } from '../../engine/runtime-root.mjs';
import { parseYamlCached } from '../lib/yaml-cached.mjs';
import { jsonClone } from '../lib/json-clone.mjs';
import { isPlainObject } from '../../engine/plain-object.mjs';
import { SEMVER } from './manifest-shape.mjs';
import { fail } from './slot-errors.mjs';

/** The bundle the build of @starci/hfs writes from packages/hfs/catalog (scripts/bundle-catalog.mts). */
const HFS_RULES_FILE = 'knowledge/hfs/rules.json';
const ENFORCER_FAMILIES = Object.freeze(['eslint-be', 'eslint-fe', 'grammar-lint', 'eslint-grammar', 'stylelint', 'machine', 'hfs', 'work-validate', 'sonar', 'runtime']);
const FINDING_CODE = /^[A-Z][A-Z0-9]*(_[A-Z0-9]+)+$/;
const ENFORCER_ID = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;
const FILE_ENFORCERS = new Set(['grammar-lint', 'machine', 'hfs', 'work-validate', 'sonar', 'runtime']);
/**
 * The enforcer kinds that run only inside the StarCi runtime repository (`starci runtime check`, `starci work`): no published package carries
 * them, so no package spec can hold them (the runtime has no specs of its own; the package clean-test and the
 * scaffold e2e are its tests), and no example app is a product they judge. A rule is runtime-judged when every enforcer it has is of these kinds.
 */
export const RUNTIME_ONLY_ENFORCERS = Object.freeze(['grammar-lint', 'work-validate', 'runtime']);
const RULE_KEYS = new Set(['id', 'topic', 'code', 'law', 'failureCodes', 'enforcers', 'covers', 'split']);
const ENFORCER_KEYS = new Set(['kind', 'id', 'status', 'at']);

function vocabularyProblems(catalog: Parsed, key: Parsed, names: Parsed, bad: string[]): void {
  if (!isPlainObject(catalog[key])) { bad.push(`${key} must be a map`); return; }
  if (JSON.stringify(Object.keys(catalog[key])) !== JSON.stringify(names)) bad.push(`${key} must list exactly ${names.join(', ')} in that order`);
  for (const [name, text] of Object.entries(catalog[key])) {
    if (typeof text !== 'string' || !text.trim()) bad.push(`${key}.${name} needs a description`);
  }
}

function checkCatalogHeader(catalog: Parsed, bad: string[]) {
  for (const key of Object.keys(catalog)) {
    if (!['schema', 'version', 'enforcerKinds', 'sharedEnforcers', 'rules'].includes(key)) bad.push(`unknown top-level key ${key}`);
  }
  if (catalog.schema !== 'starci/hfs-rules') bad.push('schema must be starci/hfs-rules');
  if (!SEMVER.test(String(catalog.version))) bad.push('version must be MAJOR.MINOR.PATCH');
  vocabularyProblems(catalog, 'enforcerKinds', ENFORCER_FAMILIES, bad);
}

function checkRuleIdentity(rule: Parsed, index: Parsed, catalog: Parsed, at: Parsed, label: Parsed, bad: string[]) {
  if (typeof rule.id !== 'string' || !/^[a-z0-9]+(?:[.-][a-z0-9]+)*$/.test(rule.id)) bad.push(`${at}.id must be a lower-case truth name`);
  else if (index > 0 && typeof catalog.rules[index - 1]?.id === 'string' && rule.id <= catalog.rules[index - 1].id) bad.push(`${label} is out of order: ids must increase, and ${catalog.rules[index - 1].id} comes before it`);
  if (!FINDING_CODE.test(String(rule.code))) bad.push(`${label}.code must be an UPPER_SNAKE finding code`);
}

function checkRuleText(rule: Parsed, label: Parsed, bad: string[]) {
  if (typeof rule.law !== 'string' || !rule.law.trim()) bad.push(`${label}.law is missing`);
  if (typeof rule.law === 'string' && rule.law.includes('\n')) bad.push(`${label}.law must be one line`);
}

function checkRuleFailureCodes(rule: Parsed, label: Parsed, codeOwner: Parsed, bad: string[]) {
  if (!Array.isArray(rule.failureCodes) || !rule.failureCodes.length || !rule.failureCodes.every((code: Parsed) => FINDING_CODE.test(String(code)))) {
    bad.push(`${label}.failureCodes must be a non-empty list of UPPER_SNAKE codes`);
    return;
  }
  if (rule.failureCodes[0] !== rule.code) bad.push(`${label}.failureCodes must start with the rule's own code ${rule.code}`);
  if (new Set(rule.failureCodes).size !== rule.failureCodes.length) bad.push(`${label}.failureCodes repeats a code`);
  for (const code of rule.failureCodes) {
    if (codeOwner.has(code) && codeOwner.get(code) !== label) bad.push(`${label} names ${code}, which ${codeOwner.get(code)} already owns`);
    codeOwner.set(code, label);
  }
}

function checkEnforcerIdentity(enforcer: Parsed, label: Parsed, seen: Parsed, bad: string[]) {
  if (!ENFORCER_FAMILIES.includes(enforcer.kind)) bad.push(`${label}.kind must be one of ${ENFORCER_FAMILIES.join(', ')}`);
  if (!ENFORCER_ID.test(String(enforcer.id))) bad.push(`${label}.id must be kebab-case`);
  if (seen.has(`${enforcer.kind}:${enforcer.id}`)) bad.push(`${label} repeats ${enforcer.kind}:${enforcer.id}`);
  seen.add(`${enforcer.kind}:${enforcer.id}`);
}

function checkEnforcerLocation(enforcer: Parsed, label: Parsed, bad: string[]) {
  if (enforcer.at !== undefined) {
    if (typeof enforcer.at !== 'string' || !enforcer.at.trim() || enforcer.at.startsWith('/') || enforcer.at.includes('..')) bad.push(`${label}.at must be a repository-relative path`);
    if (enforcer.status === 'planned') bad.push(`${label} is planned, so it has no file yet (at)`);
    if (!FILE_ENFORCERS.has(enforcer.kind)) bad.push(`${label}.at belongs to a machine, hfs, work-validate, sonar or runtime enforcer only`);
  } else if (FILE_ENFORCERS.has(enforcer.kind) && enforcer.status !== 'planned') bad.push(`${label} exists, so it names the file (at) that emits its code`);
}

function checkEnforcer(enforcer: Parsed, index: Parsed, ruleLabel: Parsed, seen: Parsed, bad: string[]) {
  const label = `${ruleLabel}.enforcers[${index}]`;
  if (!isPlainObject(enforcer)) { bad.push(`${label} is not a map`); return; }
  for (const key of Object.keys(enforcer)) {
    if (!ENFORCER_KEYS.has(key)) bad.push(`${label} has unknown key ${key}`);
  }
  checkEnforcerIdentity(enforcer, label, seen, bad);
  if (enforcer.status !== undefined && enforcer.status !== 'planned') bad.push(`${label}.status is either absent or planned`);
  checkEnforcerLocation(enforcer, label, bad);
}

function checkRuleEnforcers(rule: Parsed, label: Parsed, bad: string[]) {
  // A rule may name no enforcer: it is held by review (CONTRIBUTING.md#ask-the-owner-first).
  if (!Array.isArray(rule.enforcers)) { bad.push(`${label}.enforcers must be a list`); return; }
  const seen = new Set();
  rule.enforcers.forEach((enforcer: Parsed, index: number) => checkEnforcer(enforcer, index, label, seen, bad));
}

function checkRule(rule: Parsed, index: Parsed, catalog: Parsed, codeOwner: Parsed, bad: string[]) {
  const at = `rules[${index}]`;
  if (!isPlainObject(rule)) { bad.push(`${at} is not a map`); return; }
  const label = typeof rule.id === 'string' ? rule.id : at;
  for (const key of Object.keys(rule)) {
    if (key === 'cases' || key === 'amendedBy') bad.push(`${label}.${key} is removed: the law states the rule as it holds now; its history lives in git`);
    else if (!RULE_KEYS.has(key)) bad.push(`${label} has unknown key ${key}`);
  }
  checkRuleIdentity(rule, index, catalog, at, label, bad);
  checkRuleText(rule, label, bad);
  checkRuleFailureCodes(rule, label, codeOwner, bad);
  checkRuleEnforcers(rule, label, bad);
}

/** Shape and semantic problems of a parsed packages/hfs/catalog/rule, in the words of modules/schemas/hfs-rules.schema.yaml. */
function ruleCatalogProblems(catalog: Parsed): string[] {
  const bad: string[] = [];
  if (!isPlainObject(catalog)) return ['the rule catalog is not a map'];
  checkCatalogHeader(catalog, bad);
  if (!Array.isArray(catalog.rules) || !catalog.rules.length) { bad.push('rules must be a non-empty list'); return bad; }
  const codeOwner = new Map();
  catalog.rules.forEach((rule: Parsed, index: number) => checkRule(rule, index, catalog, codeOwner, bad));
  return bad;
}

const deepFreeze = (value: Parsed) => { if (value && typeof value === 'object') { Object.values(value).forEach(deepFreeze); } return Object.freeze(value); };

/** One enforcer of a rule, as loadRuleCatalog returns it: the parsed row plus `planned`. */
export interface CatalogEnforcer {
  kind: string;
  id: string;
  status?: string;
  at?: string;
  planned: boolean;
}

/** One rule of packages/hfs/catalog/rule, as loadRuleCatalog returns it (frozen). */
export interface CatalogRule {
  id: string;
  topic: string;
  code: string;
  law: string;
  failureCodes: string[];
  enforcers: CatalogEnforcer[];
  /** The one condition the rule owns, `<engine>/<condition>` (the anatomy gate of `starci contexts`). */
  covers?: string;
  /** What each engine reads, for a rule two engines judge. */
  split?: string;
}

/** Which catalog loadRuleCatalog reads: `text`, else `file`, else the runtime's own under `root`; `manifest` pins the major. */
export interface RuleCatalogOptions {
  root?: string | undefined;
  file?: string | undefined;
  text?: string | undefined;
  manifest?: Pick<SlotManifest, 'major'> | undefined;
}

/** The frozen rule catalog loadRuleCatalog answers with. */
export interface RuleCatalog {
  version: string;
  major: number;
  minor: number;
  patch: number;
  enforcerKinds: Record<string, string>;
  rules: readonly CatalogRule[];
  rule: (id: string) => CatalogRule | null;
  byCode: (code: string) => CatalogRule | null;
  lintCode: (ruleId?: string | null) => string | undefined;
  forEnforcer: (kind: string, id: string) => CatalogRule[];
  planned: () => Array<{ rule: string; kind: string; id: string }>;
  unbuilt: () => CatalogRule[];
}

/**
 * The parsed and validated HFS rule catalog. `text` (or `file`, or `root`) selects the source; the default is the runtime's
 * own packages/hfs/catalog/rule. A catalog that breaks its shape or a semantic rule is refused whole (HFS_RULES_INVALID), and
 * so is one whose major differs from the slot manifest passed as `manifest` (HFS_MANIFEST_MAJOR_MISMATCH).
 * Answers: rule(id), byCode(code), forEnforcer(kind, id), planned() and unbuilt().
 */
export function loadRuleCatalog({ root = skillRoot, file = path.join(root, HFS_RULES_FILE), text, manifest }: RuleCatalogOptions = {}): RuleCatalog {
  let doc: Parsed;
  try { doc = parseYamlCached(text ?? fs.readFileSync(file, 'utf8')); } catch (error) { fail('HFS_RULES_INVALID', `the rule catalog cannot be read (${String((error as { message?: unknown } | null)?.message ?? error).split('\n')[0]})`, { file }); }
  const problems = ruleCatalogProblems(doc);
  if (problems.length) { fail('HFS_RULES_INVALID', `the rule catalog breaks its schema: ${problems.slice(0, 5).join('; ')}${problems.length > 5 ? '; and ' + (problems.length - 5) + ' more' : ''}`, { file, problems }); }
  const [major, minor, patch] = doc.version.split('.').map(Number);
  if (manifest && manifest.major !== major) fail('HFS_MANIFEST_MAJOR_MISMATCH', `the rule catalog is major ${major} but the slot manifest is major ${manifest.major}`, { catalog: major, manifest: manifest.major });
  const list: CatalogRule[] = deepFreeze(doc.rules.map((rule: Parsed) => ({ ...rule, enforcers: rule.enforcers.map((enforcer: Parsed) => ({ ...enforcer, planned: enforcer.status === 'planned' })) })));
  const byId = new Map<string, CatalogRule>(list.map((rule): [string, CatalogRule] => [rule.id, rule]));
  const byCode = new Map<string, CatalogRule>(list.flatMap((rule) => rule.failureCodes.map((code): [string, CatalogRule] => [code, rule])));
  return Object.freeze({
    version: doc.version, major, minor, patch,
    enforcerKinds: deepFreeze(jsonClone(doc.enforcerKinds)),
    rules: list,
    /** The rule with this name, or null. */
    rule: (id: string) => byId.get(id) ?? null,
    /** The rule that owns this failure code (its own or a sub-check code), or null. */
    byCode: (code: string) => byCode.get(code) ?? null,
    /** The catalogued why code of a lint finding's rule id (`starci-be/<id>`, `starci-fe/<id>`), or undefined. */
    lintCode: (ruleId?: string | null) => {
      const [plugin, id] = String(ruleId ?? '').split('/');
      const kind = (plugin === 'starci-be' && 'eslint-be') || (plugin === 'starci-fe' && 'eslint-fe') || (plugin === 'starci-grammar' && 'eslint-grammar') || null;
      return kind ? list.find((rule: Parsed) => rule.enforcers.some((enforcer: Parsed) => enforcer.kind === kind && enforcer.id === id))?.code : undefined;
    },
    /** The rules one enforcer judges, e.g. forEnforcer('eslint-be', 'error-home'). */
    forEnforcer: (kind: string, id: string) => list.filter((rule: Parsed) => rule.enforcers.some((enforcer: Parsed) => enforcer.kind === kind && enforcer.id === id)),
    /** Every enforcer still owed, as {rule, kind, id}. */
    planned: () => list.flatMap((rule: Parsed) => rule.enforcers.filter((enforcer: Parsed) => enforcer.planned).map((enforcer: Parsed) => ({ rule: rule.id, kind: enforcer.kind, id: enforcer.id }))),
    /** The rules with no existing enforcer at all. */
    unbuilt: () => list.filter((rule: Parsed) => rule.enforcers.every((enforcer: Parsed) => enforcer.planned)),
  });
}

/** The rules of this runtime's catalog, frozen, in id order. */
export const rules = (options: Parsed) => loadRuleCatalog(options).rules;
