// rule-catalog.mts - the rules of the HFS: one file a rule in packages/hfs/catalog/rule, bundled by the build into knowledge/hfs/rules.json. A row holds the law and the codes that report
// it; who raises a code stands in the code itself, and code-sets.spec.mts proves that every code a row names is raised and has its message.
import fs from 'node:fs';
import path from 'node:path';
import { skillRoot } from '../../engine/runtime-root.mjs';
import { isPlainObject } from '../../engine/plain-object.mjs';
import { fail } from './slot-errors.mjs';

const HFS_RULES_FILE = 'knowledge/hfs/rules.json';
const RULE_ID = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const FINDING_CODE = /^[A-Z][A-Z0-9]*(_[A-Z0-9]+)+$/;

/** One rule: `id` is its file name, `topic` its folder. */
export interface CatalogRule {
  readonly id: string;
  readonly topic: string;
  readonly law: string;
  readonly codes: readonly string[];
}

/** The rules, in the order of their ids. */
export interface RuleCatalog {
  readonly rules: readonly CatalogRule[];
  /** The rule with this name, or null. */
  readonly rule: (id: string) => CatalogRule | null;
  /** The rule that owns this code, or null. */
  readonly byCode: (code: string) => CatalogRule | null;
}

function ruleProblems(rule: unknown, index: number, owner: Map<string, string>): string[] {
  if (!isPlainObject(rule)) return [`rules[${String(index)}] is not a map`];
  const { id, law, codes, topic, ...rest } = rule as Record<string, unknown>;
  if (typeof id !== 'string' || !RULE_ID.test(id)) return [`rules[${String(index)}].id must be a kebab-case name`];
  const bad = Object.keys(rest).map((key) => `${id} has unknown key ${key}`);
  if (typeof topic !== 'string') bad.push(`${id} stands in no folder`);
  if (typeof law !== 'string' || !law.trim() || law.trim().includes('\n')) bad.push(`${id}.law must be one line`);
  if (!Array.isArray(codes) || codes.length === 0) return [...bad, `${id}.codes must be a non-empty list`];
  for (const code of codes as unknown[]) {
    if (typeof code !== 'string' || !FINDING_CODE.test(code)) bad.push(`${id}.codes holds ${String(code)}, which is no UPPER_SNAKE code`);
    else if (owner.has(code)) bad.push(`${id} names ${code}, which ${owner.get(code) ?? ''} already owns`);
    else owner.set(code, id);
  }
  return bad;
}

/** The rule catalog of `text`, else of the runtime under `root`. One that breaks its shape is refused whole (HFS_RULES_INVALID). */
export function loadRuleCatalog({ root = skillRoot, text }: { root?: string | undefined; text?: string | undefined } = {}): RuleCatalog {
  const file = path.join(root, HFS_RULES_FILE);
  let rows: unknown;
  try { rows = JSON.parse(text ?? fs.readFileSync(file, 'utf8')); } catch (error) { fail('HFS_RULES_INVALID', `the rule catalog cannot be read (${error instanceof Error ? error.message : String(error)})`, { file }); }
  if (!Array.isArray(rows) || rows.length === 0) fail('HFS_RULES_INVALID', 'the rule catalog must be a non-empty list', { file });
  const owner = new Map<string, string>();
  const problems = (rows as unknown[]).flatMap((rule, index) => ruleProblems(rule, index, owner));
  const rules = rows as readonly CatalogRule[];
  if (new Set(rules.map((rule) => rule.id)).size !== rules.length) problems.push('two rules have one name');
  if (problems.length > 0) fail('HFS_RULES_INVALID', `the rule catalog breaks its schema: ${problems.slice(0, 5).join('; ')}`, { file, problems });
  const byId = new Map(rules.map((rule) => [rule.id, rule]));
  return Object.freeze({ rules: Object.freeze(rules), rule: (id: string) => byId.get(id) ?? null, byCode: (code: string) => byId.get(owner.get(code) ?? '') ?? null });
}
