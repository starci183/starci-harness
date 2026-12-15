// sops-recipients.mts - the recipient policy of every app's sealed members (owner, 2026-11-21, model B; contexts/project/stacks.md PROJECT-STACKS-5):
// which public age recipients each environment's `.sops.yaml` rule and members hold, exactly. The policy is data, knowledge/hfs/sops-recipients.yaml
// (the shipped copy of the harness repository's ops/vps/recipients.yaml): `harness` (the public half of the harness SOPS_AGE_KEY), the managed
// servers with their server and backup recipients, and the apps with a project CI recipient or one per deployed unit for its exact
// vps-ci member. Public halves only. No private key is read or derived.
import fs from 'node:fs';
import path from 'node:path';
import { isPlainObject as plain } from '../../engine/plain-object.mjs';
import { parseYaml } from '../../engine/yaml.mjs';
import { decodeRecipient } from '../hfs/secret-bootstrap-crypto.mjs';
import { isUnitId, levelOf } from './stack-units.mjs';

/** The shipped policy file. */
export const RECIPIENT_POLICY_FILE = new URL('../../knowledge/hfs/sops-recipients.yaml', import.meta.url);
/** Where the policy is owned, for the messages that tell the owner what to change. */
export const RECIPIENT_POLICY_OWNER = 'ops/vps/recipients.yaml of the harness repository';

const RECIPIENT = /^age1[a-z0-9]+$/u;
/** The tokens an environment's set is written in. */
export const RECIPIENT_TOKENS = ['harness', 'server', 'backup', 'ci'] as const;
export type RecipientToken = (typeof RECIPIENT_TOKENS)[number];

/** One managed server: its own recipient and its backup recipient (null until minted). */
export interface ServerRecipients { server: string | null; backup: string | null; enforce: boolean | null }

/** The two grants are exclusive. A per-unit recipient can only open the transport member of that unit. */
export interface AppRecipients { ci: string | null; ciByUnit?: Record<string, string> }

/** The recipient policy. */
export interface RecipientPolicy {
  harness: string;
  /** Whether R451 blocks (error) or only warns; a server's own `enforce` overrides it for its environments. */
  enforce: boolean;
  servers: Record<string, ServerRecipients>;
  /** Per app (its hfs.json `project`): its own CI recipient. */
  apps: Record<string, AppRecipients>;
  environments: Record<string, RecipientToken[]>;
  otherwise: RecipientToken[];
}

const recipientOrNull = (value: unknown): string | null => (typeof value === 'string' && RECIPIENT.test(value) ? value : null);
const tokens = (value: unknown, where: string): RecipientToken[] => {
  if (!Array.isArray(value) || value.length === 0 || new Set(value).size !== value.length || value.some((token) => !RECIPIENT_TOKENS.includes(token as RecipientToken)))
    throw new Error(`the recipient policy ${where} must be a non-empty list of ${RECIPIENT_TOKENS.join(', ')}`);
  return value as RecipientToken[];
};

function fields(value: unknown, where: string, allowed?: readonly string[]): Record<string, unknown> {
  if (!plain(value) || (allowed && Object.keys(value).some((key) => !allowed.includes(key))))
    throw new Error(`the recipient policy ${where} must be a mapping of declared fields`);
  return value;
}

function parseApp(id: string, entry: unknown): AppRecipients {
  const where = `apps.${id}`;
  const app = fields(entry, where, ['ci', 'ciByUnit']);
  if (!/^[a-z0-9][a-z0-9-]*$/u.test(id) || Object.keys(app).length !== 1)
    throw new Error(`the recipient policy ${where} must declare exactly one of ci and ciByUnit`);
  if (Object.hasOwn(app, 'ci')) {
    if (app.ci !== null && recipientOrNull(app.ci) === null) throw new Error(`the recipient policy ${where}.ci must be one public age recipient (age1...)`);
    return { ci: recipientOrNull(app.ci) };
  }
  const grants = fields(app.ciByUnit, `${where}.ciByUnit`);
  if (!Object.keys(grants).length) throw new Error(`the recipient policy ${where}.ciByUnit needs a deployed unit`);
  const ciByUnit: Record<string, string> = {};
  for (const [unit, value] of Object.entries(grants)) {
    if (!isUnitId(unit) || levelOf(unit) === 'dev') throw new Error(`${where}.ciByUnit only accepts staging/<stack> and prod/<stack>`);
    const key = recipientOrNull(value);
    if (!key) throw new Error(`${where}.ciByUnit.${unit} needs a public age recipient`);
    decodeRecipient(key);
    ciByUnit[unit] = key;
  }
  return { ci: null, ciByUnit };
}

/** The policy a document states; throws naming what is malformed. */
export function recipientPolicyOf(doc: unknown): RecipientPolicy {
  if (!plain(doc) || (doc as Record<string, unknown>).schema !== 'starci/sops-recipients') throw new Error('the recipient policy must be schema starci/sops-recipients');
  const record = fields(doc, 'root', ['schema', 'harness', 'servers', 'apps', 'environments', 'otherwise', 'enforce']);
  const harness = recipientOrNull(record.harness);
  if (harness === null) throw new Error('the recipient policy must name the harness recipient (age1...)');
  const servers: Record<string, ServerRecipients> = {};
  for (const [id, entry] of Object.entries(fields(record.servers, 'servers'))) {
    const server = fields(entry, `servers.${id}`, ['server', 'backup', 'enforce']);
    if (!/^[a-z0-9][a-z0-9-]*$/u.test(id) || (server.enforce !== undefined && typeof server.enforce !== 'boolean')
      || [server.server, server.backup].some((value) => value !== null && recipientOrNull(value) === null))
      throw new Error(`the recipient policy servers.${id} needs server and backup recipients or null, and optional boolean enforce`);
    servers[id] = { server: recipientOrNull(server.server), backup: recipientOrNull(server.backup), enforce: typeof server.enforce === 'boolean' ? server.enforce : null };
  }
  const apps: Record<string, AppRecipients> = {};
  if (record.apps !== undefined) for (const [id, entry] of Object.entries(fields(record.apps, 'apps'))) apps[id] = parseApp(id, entry);
  // No CI recipient may also be an infrastructure recipient, another project's recipient or another unit's.
  const owners = new Map<string, string>([[harness, 'the harness key']]);
  for (const [id, entry] of Object.entries(servers)) {
    for (const kind of ['server', 'backup'] as const) {
      const key = entry[kind];
      if (!key) continue;
      if (owners.has(key)) throw new Error(`the recipient policy servers.${id}.${kind} duplicates ${owners.get(key)}`);
      owners.set(key, `the ${kind} key of ${id}`);
    }
  }
  for (const [id, entry] of Object.entries(apps)) {
    const grants = entry.ci ? [['', entry.ci] as const] : Object.entries(entry.ciByUnit ?? {});
    for (const [unit, key] of grants) {
      const held = owners.get(key);
      if (held !== undefined) throw new Error(`the recipient policy apps.${id}.${unit ? 'ciByUnit.' + unit : 'ci'} is also ${held}: each project has a CI key of its own`);
      owners.set(key, `the CI key of ${id}${unit ? ' ' + unit : ''}`);
    }
  }
  const environments: Record<string, RecipientToken[]> = {};
  for (const [env, list] of Object.entries(fields(record.environments, 'environments', ['dev', 'prod', 'staging']))) environments[env] = tokens(list, `environments.${env}`);
  if (record.enforce !== undefined && typeof record.enforce !== 'boolean') throw new Error('the recipient policy enforce must be true or false');
  const otherwise = tokens(record.otherwise, 'otherwise');
  const ci = Object.values(apps).some((app) => app.ci || app.ciByUnit);
  if (environments.dev?.join() !== 'harness') throw new Error('the recipient policy dev set must be harness alone');
  for (const set of [otherwise, environments.prod, environments.staging]) {
    if (set && (!set.includes('server') || !set.includes('backup') || set.includes('harness') || (ci && !set.includes('ci'))))
      throw new Error('the recipient policy deployed sets require server, backup and ci when declared');
  }
  return { harness, enforce: record.enforce === true, servers, apps, environments, otherwise };
}

let cached: RecipientPolicy | undefined;
/** The shipped policy, read once. */
export function recipientPolicy(): RecipientPolicy {
  cached ??= recipientPolicyOf(parseYaml(fs.readFileSync(RECIPIENT_POLICY_FILE, 'utf8')));
  return cached;
}

/** The tokens of unit `env`'s set: the policy is keyed by level (dev, staging, prod), so a unit `<env>/<stack>` takes its level's set. */
export const tokensOf = (policy: RecipientPolicy, env: string): RecipientToken[] => { const level = levelOf(env); return (level === null ? undefined : policy.environments[level]) ?? policy.otherwise; };

/** True when `env`'s set is the harness recipient alone: a dev environment, which this machine opens with the harness key. */
export const isHarnessEnvironment = (policy: RecipientPolicy, env: string): boolean => {
  const set = tokensOf(policy, env);
  return set.length === 1 && set[0] === 'harness';
};

/** What one recipient is to the policy: the harness key, a declared server's own or backup key, or an identity only this app knows. */
export type RecipientKind = { kind: 'harness' } | { kind: 'server' | 'backup'; server: string } | { kind: 'ci'; app: string; unit?: string } | { kind: 'app-only' };
export function recipientKind(policy: RecipientPolicy, recipient: string): RecipientKind {
  if (recipient === policy.harness) return { kind: 'harness' };
  for (const [id, entry] of Object.entries(policy.servers)) {
    if (entry.server === recipient) return { kind: 'server', server: id };
    if (entry.backup === recipient) return { kind: 'backup', server: id };
  }
  for (const [id, entry] of Object.entries(policy.apps)) {
    if (entry.ci === recipient) return { kind: 'ci', app: id };
    for (const [unit, key] of Object.entries(entry.ciByUnit ?? {})) if (key === recipient) return { kind: 'ci', app: id, unit };
  }
  return { kind: 'app-only' };
}

/** Whether R451 blocks for an environment deploying to `server` (null: dev, a catch-all, or no known server): the server's own switch, else the global one. */
export const enforcedFor = (policy: RecipientPolicy, server: string | null): boolean => (server === null ? null : policy.servers[server]?.enforce ?? null) ?? policy.enforce;

/** The set an environment must hold: the recipients resolved so far, and why any token could not be resolved (public facts only). */
export interface ExpectedRecipients {
  env: string;
  tokens: RecipientToken[];
  recipients: string[];
  /** The managed server the environment deploys to, when its recorded server recipient is a declared one. */
  server: string | null;
  /** One line per token that has no recipient yet; empty when the set is complete. */
  unresolved: string[];
}

/** The deploy server recipient unit `env` records (`environments.<env>/<stack>.deploy.remote.serverRecipient`), or null. */
export function serverRecipientOf(stackDoc: unknown, env: string): string | null {
  const environments = plain(stackDoc) ? (stackDoc as Record<string, unknown>).environments : null;
  const spec = plain(environments) ? (environments as Record<string, unknown>)[env] : null;
  const deploy = plain(spec) ? (spec as Record<string, unknown>).deploy : null;
  const remote = plain(deploy) ? (deploy as Record<string, unknown>).remote : null;
  return plain(remote) ? recipientOrNull((remote as Record<string, unknown>).serverRecipient) : null;
}

/** The exact set `env` of `app` (its hfs.json project; null when unknown) must hold under `policy`, given the server recipient it records. */
export function expectedRecipients(policy: RecipientPolicy, env: string, recorded: string | null, app: string | null = null, file?: string): ExpectedRecipients {
  const set = tokensOf(policy, env);
  const recipients: string[] = [];
  const unresolved: string[] = [];
  const known = recorded === null ? null : recipientKind(policy, recorded);
  const server = known?.kind === 'server' ? known.server : null;
  for (const token of set) {
    if (token === 'harness') { recipients.push(policy.harness); continue; }
    if (token === 'ci') {
      const project = app === null ? undefined : policy.apps[app];
      const key = project?.ci ?? (file === transportMember(env) ? project?.ciByUnit?.[env] : undefined);
      if (key) recipients.push(key);
      continue;
    }
    if (recorded === null) { unresolved.push(`${env} records no deploy server (environments.${env}.deploy.remote.serverRecipient): make the server key with \`starci app secret server-key --env ${env} --execute\``); break; }
    if (server === null) { unresolved.push(`the server recipient ${recorded} that ${env} records is no server of ${RECIPIENT_POLICY_OWNER}: declare the server there (public half only)`); break; }
    const entry = policy.servers[server] as ServerRecipients;
    const value = token === 'server' ? entry.server : entry.backup;
    if (value === null) unresolved.push(`server ${server} has no ${token} recipient in ${RECIPIENT_POLICY_OWNER} yet${token === 'backup' ? ' (owed: the backup key of the server, its private half only in a GitHub Environment secret of the harness repository)' : ''}`);
    else recipients.push(value);
  }
  return { env, tokens: set, recipients, server, unresolved };
}

/** One creation rule of a `.sops.yaml`, as written. */
export interface CreationRule { path_regex?: unknown; age?: unknown; [name: string]: unknown }

/** The creation rules of a `.sops.yaml` text; null when it is not YAML or holds no list. */
export function creationRulesOf(text: string | null): CreationRule[] | null {
  if (text === null) return null;
  let doc: unknown;
  try { doc = parseYaml(text); } catch { return null; }
  const rules = plain(doc) ? (doc as Record<string, unknown>).creation_rules : null;
  return Array.isArray(rules) && rules.every((rule): rule is CreationRule => plain(rule)) ? rules : null;
}

/** The public recipients a rule names. */
export const ruleRecipients = (rule: CreationRule): string[] => (typeof rule.age === 'string' ? rule.age.split(',').map((value) => value.trim()).filter(Boolean) : []);

/** Whether `rule` matches the app-relative `file` as sops reads it (the path as written, or with backslashes); a rule with no path_regex matches all. */
export function ruleMatches(rule: CreationRule, file: string): boolean {
  if (typeof rule.path_regex !== 'string') return rule.path_regex === undefined;
  try {
    const regex = new RegExp(rule.path_regex, 'u');
    return regex.test(file) || regex.test(file.replaceAll('/', '\\'));
  } catch { return false; }
}

/** The index of the first rule sops uses for `file`, or -1. */
export const firstRuleFor = (rules: readonly CreationRule[], file: string): number => rules.findIndex((rule) => ruleMatches(rule, file));

/** The path of a member of unit `env` (`<env>/<stack>`), the probe a rule is matched against. */
export const memberProbe = (env: string): string => `.starcistacks/${env}/secrets/member.enc.yaml`;
/** The only member a scoped CI identity opens. The app-relative path is exact. */
export const transportMember = (env: string): string => `.starcistacks/${env}/secrets/vps-ci.enc.yaml`;
/** A unit no app declares: a rule that matches its member reaches every unit without a rule of its own. */
export const UNDECLARED_PROBE_ENV = 'an-undeclared-environment/an-undeclared-stack';

/** The sorted, de-duplicated copy of a recipient list, for comparing sets. */
export const recipientSet = (values: readonly string[]): string[] => [...new Set(values)].sort();
/** Whether two recipient lists hold the same set. */
export const sameRecipients = (left: readonly string[], right: readonly string[]): boolean => recipientSet(left).join(',') === recipientSet(right).join(',');

/** The app a repository is to the policy: its hfs.json `project`, or null. */
export function policyAppOf(repoRoot: string): string | null {
  try {
    const doc = JSON.parse(fs.readFileSync(path.join(repoRoot, 'hfs.json'), 'utf8')) as unknown;
    const project = plain(doc) ? (doc as Record<string, unknown>).project : null;
    return typeof project === 'string' && /^[a-z0-9][a-z0-9-]*$/u.test(project) ? project : null;
  } catch { return null; }
}
