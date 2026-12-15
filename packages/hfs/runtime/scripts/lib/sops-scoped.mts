// One source of truth for the scoped public rules used by init, the seal adapter and R451.
import fs from 'node:fs';
import path from 'node:path';
import { parseYaml } from '../../engine/yaml.mjs';
import {
  creationRulesOf, expectedRecipients, firstRuleFor, memberProbe, policyAppOf, recipientPolicy,
  ruleRecipients, sameRecipients, serverRecipientOf, transportMember, type CreationRule, type RecipientPolicy,
} from './sops-recipients.mjs';
import { declaredUnits, unitOfPath } from './stack-units.mjs';

const memberPrefix = (unit: string): string => String.raw`\.starcistacks[/\\]` + unit.split('/').join(String.raw`[/\\]`) + String.raw`[/\\]secrets[/\\]`;

/** The regular rule for the unit's entire member directory. */
export const environmentRule = (unit: string): string => memberPrefix(unit) + String.raw`[^/\\]+\.enc(?:\.yaml)?$`;

/** A full-path exception for exactly one deployment transport. No alternate member suffix is admitted. */
export const transportRule = (unit: string): string => '^' + memberPrefix(unit) + String.raw`vps-ci\.enc\.yaml$`;

interface Template { unit: string; probe: string; recipients: string[]; regex: string }

function templates(policy: RecipientPolicy, app: string, stackDoc: unknown): Template[] {
  const grants = policy.apps[app]?.ciByUnit;
  const units = declaredUnits(stackDoc).sort();
  if (!grants || Object.keys(grants).some((unit) => !units.includes(unit)))
    throw new Error('ciByUnit must name declared deployed units');
  const result: Template[] = [];
  for (const unit of units) {
    const server = serverRecipientOf(stackDoc, unit);
    function add(probe: string, regex: string): void {
      const set = expectedRecipients(policy, unit, server, app, probe);
      if (set.unresolved.length) throw new Error(`${unit} has no complete recipient set`);
      result.push({ unit, regex, probe, recipients: set.recipients });
    }
    if (grants[unit]) add(transportMember(unit), transportRule(unit));
    add(memberProbe(unit), environmentRule(unit));
  }
  return result;
}

interface Rule extends CreationRule { path_regex: string; age: string }

/** Enforce the closed set of rule paths. Only initialization may supply missing rules and it never rotates an existing grant. */
export function scopedRules(policy: RecipientPolicy, app: string, stackDoc: unknown, rules: readonly CreationRule[], initialize = false): { rules: Rule[]; written: string[]; kept: string[]; skipped: string[] } {
  const wanted = templates(policy, app, stackDoc);
  const seen = new Set<string>();
  for (const rule of rules) {
    const entry = wanted.find(({ regex }) => regex === rule.path_regex);
    if (!entry || Object.keys(rule).some((k) => k !== 'path_regex' && k !== 'age') || seen.has(entry.regex))
      throw new Error('ciByUnit requires one exact transport rule per grant and one default rule per unit, with age only');
    const actual = ruleRecipients(rule);
    if (typeof rule.age !== 'string' || rule.age.split(',').length !== entry.recipients.length || !sameRecipients(actual, entry.recipients))
      throw new Error(`recipient drift in ${entry.probe}`);
    seen.add(entry.regex);
  }
  const written = new Set<string>();
  const ordered: Rule[] = [];
  for (const entry of wanted) {
    if (!seen.has(entry.regex)) {
      if (!initialize) throw new Error(`missing rule for ${entry.probe}`);
      written.add(entry.unit);
    } else if (rules[firstRuleFor(rules, entry.probe)]?.path_regex !== entry.regex) {
      throw new Error(`the rule for ${entry.probe} must precede its default`);
    }
    ordered.push({ path_regex: entry.regex, age: entry.recipients.join(',') });
  }
  return { rules: ordered, written: [...written], kept: declaredUnits(stackDoc).filter((unit) => !written.has(unit)), skipped: [] };
}

/** Resolve each seal against its exact policy. A stale file or an explicit list never overrides a scoped rule. */
export function scopedSealRecipients(repoRoot: string, file: string, named: readonly string[], policy: RecipientPolicy = recipientPolicy()): string[] | null {
  const relative = path.relative(repoRoot, file).split(path.sep).join('/');
  if (!unitOfPath(relative)) return null;
  const app = policyAppOf(repoRoot);
  if (!app || !policy.apps[app]?.ciByUnit) return null;
  const doc: unknown = parseYaml(fs.readFileSync(path.join(repoRoot, '.starcistacks', 'application-stacks.yaml'), 'utf8'));
  const rules = creationRulesOf(fs.readFileSync(path.join(repoRoot, '.sops.yaml'), 'utf8'));
  if (!rules) throw new Error('ciByUnit requires a valid creation_rules list');
  scopedRules(policy, app, doc, rules);
  const selected = rules[firstRuleFor(rules, relative)];
  if (!selected) throw new Error('no matching rule for this member');
  const recipients = ruleRecipients(selected);
  if (named.length && (named.length !== recipients.length || !sameRecipients(named, recipients))) throw new Error('explicit recipients differ from the scoped policy');
  return recipients;
}
