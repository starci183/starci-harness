// gate.mts - `starci app check --release` (formerly `starci app release gate`): the honest release check. It runs the app's own gates on a clean HEAD and when all required gates pass it
// writes the L4 record <git-common-dir>/starci-release/<HEAD sha>.l4.json (head, tag, per-gate log path and sha256) and creates the annotated tag.
// The canon pre-push hook lets main and v* tags through only for a HEAD with that tag and that record. Nothing is pushed here (see push.mts).
// The gate list comes from the optional `release:` block of .starcistacks/application-stacks.yaml, else from the app's managed package scripts.
// Commands are argument arrays (never shell strings) run through ctx.spawn; a git tool call always goes through the same seam.
// A row `app check` already judges takes the verdict of the green `app-check` row of the run (coveredBy); a row that still runs a heavy command goes through the governor (ctx.heavy).
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { isPlainObject as plain } from '../runtime/engine/plain-object.mjs';
import { qualityServices, serviceBindings, projectServiceCredential, serviceCredentialNames } from '../runtime/scripts/hfs/ci-declaration.mjs';
import { repositoryName, identityQueryEnvironment } from '../runtime/scripts/hfs/repo-identity.mjs';
import { serviceCredentialFile, serviceCredentialValue } from '../runtime/scripts/hfs/secret-store.mjs';
import { openHfs } from '../runtime/scripts/hfs/slots.mjs';
import { firstLine, lines, tool } from '../stack/context.mjs';
import { failure, refusal } from '../stack/errors.mjs';
import { produceLintReports } from './lint-report.mjs';
import { URGENT_RULING, l4Path, readUrgent, recordRow, writeUrgent } from './records.mjs';
import { sonarQualityGate } from './sonar-quality-gate.mjs';
import type { SpawnResult, VerbContext, VerbResult } from './index.mjs';
import type { HeavyRequest } from '../stack/context.mjs';
import { judgedRun } from '../runtime/scripts/api/node/run-node.mjs';
import { readVerifyLock, type VerifyLock } from './cache-verify-lock.mjs';
import { activeProfile } from '../runtime/scripts/hfs/branch-profile.mjs';
import type { ProfileGate } from '../runtime/scripts/lib/stack-declaration.mjs';

/** One gate of the release: a name, an argument array (never a shell string), an optional jest summary and extra environment. */
export interface Gate {
  name: string; command: string[]; summary: string | null; env: Record<string, string>;
  provider?: SonarProvider; credentialNames?: string[]; teardownOf?: string; runDirectly?: boolean;
}
// reason: the quality services come from the YAML-parsed stack declaration (ci-declaration.mts qualityServices); the gate reads only the fields it names
type Services = any;
type SonarProvider = any;
/** The release block normalised, with the package version: what `release gate` and `release push` run. */
export interface ReleaseConfig {
  root?: string; version?: string; gates: Gate[]; tagPrefix: string; defaultBranch: string; requireCi: boolean; services: Services;
}
/** What running (or reusing) a gate answers: the row the L4 and urgent records carry. */
export interface GateRow {
  name: string; command: string | null; pass: boolean; detail: string; log: string | null; logSha256: string | null;
  seconds?: number; summary?: unknown; env?: string[]; // absent on the row of a check that had nothing to run
  reused?: boolean; note?: string;
  /** A row that ran nothing and took the verdict of another row of the same gate run: which row, on which sha, and the log that verdict stands on. */
  reusedFrom?: { gate: string; head: string; command: string | null; log: string | null; logSha256: string | null };
}
/** What a git call answers. */
export interface GitResult { code: number | null; stdout: string; stderr: string }
/** The tag the release uses and whether it is on HEAD, free or taken. */
export interface ChosenTag { tag: string; state: 'on-head' | 'taken' | 'free' }
/** The facts known before a gate runs. */
export interface Facts { head: string; chosen: ChosenTag; red: string[]; out: string[] }
/** The options of one gate run. */
export interface RunOptions { dir: string; platform: string; credentialNames: string[]; preface?: string; fresh?: boolean; freshFamilies?: readonly string[] }

export const RELEASE_CODE = 'RELEASE_CONFIG_INVALID';
const SONAR_UNREACHABLE = 'SONAR_UNREACHABLE';

const FIELDS = new Set(['gates', 'tagPrefix', 'defaultBranch', 'requireCi']);
/** The note a release that does not wait for CI carries in its L4 record and its push output. */
export const CI_NOT_REQUIRED = 'CI not required by release.requireCi=false: the local release gate, this L4 record and the annotated tag, is the release proof';
const GATE_FIELDS = new Set(['name', 'command', 'summary', 'env']);
const GATE_NAME = /^[a-z][a-z0-9-]*$/u;
const TOKEN = /^[A-Za-z0-9_@%+=:,./\\-]+$/u;
const ENV_KEY = /^[A-Z][A-Z0-9_]*$/u;
const REF_NAME = /^[A-Za-z0-9._/][A-Za-z0-9._/-]*$/u;
const PREFIX = /^[A-Za-z][A-Za-z0-9._-]{0,19}$/u;
export const VERSION = /^(\d+)\.(\d+)\.(\d+)$/u;
const THRESHOLD_MISS = /coverage threshold .* not met/gu;
const WRAPPED = new Set(['npm', 'npx']);
// Every row the managed CI runs, so a release that does not wait for its candidate CI (release.requireCi false) still ran them all locally:
// fast (audit, format, typecheck), lint, test + coverage (the managed `test` script is the per-file floor), build, the database lint, and Sonar.
/**
 * The cache use of the release check (contexts/project/check-cache.md, "The release"): by default every row runs diff-only against the warm committed cache the
 * release commit carries, trusted only while the newest cache verify of the default branch or of the release's own sha is green (or none has run yet,
 * cache-verify-lock.mts). A red or unreadable verify, or an explicit `--fresh`, runs the `app-check` row as `starci app check --env prod --fresh`: every family
 * is recomputed from scratch and the records are rewritten, so the rows after it reuse what it just judged. `--full` no longer means fresh.
 * The reuse is real (`coveredBy`): a row `app check` already judges runs no child and takes the verdict of the `app-check` row of the same run, on the same sha.
 */
export const APP_CHECK_COMMAND: readonly string[] = ['npx', 'starci', 'app', 'check', '--env', 'prod'];
const isAppCheck = (command: readonly string[]): boolean => command.length === APP_CHECK_COMMAND.length && command.every((word, index) => word === APP_CHECK_COMMAND[index]);

/**
 * The command a gate row runs: in a fresh run the `app check --env prod` row gains `--fresh`; under a partial trust it gains `--fresh-gate <family>` for each family the
 * red verify did not prove, so those recompute while the rest reuse the committed records. Every other row is unchanged.
 */
export const rowCommand = (command: readonly string[], fresh: boolean, freshFamilies: readonly string[] = []): readonly string[] => {
  if (!isAppCheck(command)) return command;
  if (fresh) return [...command, '--fresh'];
  return freshFamilies.length === 0 ? command : [...command, ...freshFamilies.flatMap((family) => ['--fresh-gate', family])];
};
const SCRIPT_GATES = ['format:check', 'typecheck', 'build:be', 'lint', 'db:lint', 'build:fe', 'test'];
// The world layers (integration, e2e and contract: `test:integration`, `test:e2e`, `test:contract`) are no default row of the gate: they run only when someone asks for
// them (`npm run test:e2e`), never from a hook, a workflow, a lane or this gate (R12). A row an app declares of its own under `release.gates` stays its own choice.
// An app with an entity list (db/entity-list.mts) checks its entities against the migrated schema: a row of every gate, declared or default.
const DB_DRIFT_COMMAND: readonly string[] = ['npx', 'starci', 'app', 'db', 'drift'];
const DB_DRIFT: Gate = { name: 'db-drift', command: [...DB_DRIFT_COMMAND], summary: null, env: {} };

/**
 * The rows `starci app check` (whole run, `--env prod`) already judges, by gate name: the script or command the row runs by default and the family of `app check`
 * that judges it (contexts/project/check-cache.md "The command surface", "CI parity"). A row of this table whose command is the default one runs nothing when
 * the `app-check` row of the same run passed: it takes that row's verdict. A row an app declares with another command under one of these names still runs.
 * Not here, so always real rows: Sonar on the main project key (`app check` scans the derived `<key>-local`), and every row an app declares of its own (a world layer
 * among them, which no default row runs: R12).
 */
const COVERED: ReadonlyMap<string, { script?: string; command?: readonly string[]; family: string; needsDatabase?: boolean }> = new Map([
  ['format-check', { script: 'format:check', family: 'format (Prettier over every tracked file)' }],
  ['typecheck', { script: 'typecheck', family: 'types and build (the CI typecheck script and the tsc programs)' }],
  ['build-be', { script: 'build:be', family: 'build (build:be)' }],
  ['build-fe', { script: 'build:fe', family: 'build (each build fe)' }],
  ['lint', { script: 'lint', family: 'lint (ESLint per side and stylelint)' }],
  ['db-lint', { script: 'db:lint', family: 'db (the database rules)' }],
  ['test', { script: 'test', family: 'test (the unit specs, the merged coverage and its per-file threshold)' }],
  ['audit', { family: 'audit (the production dependency audit)' }],
  ['db-drift', { command: DB_DRIFT_COMMAND, family: 'build (the database migration checks and the entity drift)', needsDatabase: true }],
]);
/** The warning `app check` prints when its host had no database for the migration step: the drift row was not judged then. */
const DATABASE_SKIPPED = 'CI_PARITY_DB_SKIPPED';

const sameCommand = (left: readonly string[], right: readonly string[]): boolean => left.length === right.length && left.every((word, index) => word === right[index]);

/** What `app check` judges for this row, or null when the row is not one it covers (another name, or another command under a covered name). */
export function coveredBy(gate: Gate): { family: string; needsDatabase: boolean } | null {
  const covered = COVERED.get(gate.name);
  if (!covered || gate.teardownOf || gate.provider || gate.runDirectly) return null;
  const same = covered.script ? sameCommand(gate.command, ['npm', 'run', covered.script])
    : covered.command ? sameCommand(gate.command, covered.command)
      : (gate.command[0] === 'npm' && gate.command[1] === 'audit') || (gate.command[0] === 'npx' && gate.command.slice(1, 5).join(' ') === '--no-install starci app audit');
  return same ? { family: covered.family, needsDatabase: covered.needsDatabase === true } : null;
}

/** The kind of heavy slot a row's command asks the governor for, or null for a row that is no heavy child: `starci` verbs govern their own steps, `npm audit` is a registry call. */
export function heavyKindOf(gate: Gate): HeavyRequest['kind'] | null {
  const [first, second, third] = gate.command;
  if (first === 'starci' || (first === 'npx' && second === 'starci')) return null;
  if (first === 'npm' && second === 'audit') return null;
  if (first === 'npx' && gate.command.slice(1, 5).join(' ') === '--no-install starci app audit') return null;
  if (first === 'npm' && second === 'run' && /^test(?::|$)/u.test(third ?? '')) return 'test';
  if (gate.command.some((word) => /^(?:jest|vitest)(?:\.[cm]?js)?$/u.test(path.basename(word)))) return 'test';
  return 'build';
}

/** True for a branch or remote name git can take as one argument (no leading dash, only path-like characters). */
export const refName = (value: unknown): value is string => typeof value === 'string' && REF_NAME.test(value);

const scriptGate = (script: string): Gate => ({
  name: script.replaceAll(':', '-'),
  command: ['npm', 'run', script],
  summary: script === 'test' ? 'jest' : null,
  env: {},
});

/** Default gates run app-check, the enabled audit, then every managed script present in the app and the entity drift row, Sonar following when it is declared. */
function defaultGates(scripts: Record<string, unknown> | undefined, audit: Gate | null, entities: boolean): Gate[] {
  const present = SCRIPT_GATES.filter((script) => typeof scripts?.[script] === 'string');
  return [{ name: 'app-check', command: [...APP_CHECK_COMMAND], summary: null, env: {} }, ...(audit ? [audit] : []), ...present.map(scriptGate), ...(entities ? [DB_DRIFT] : [])];
}

/** Shared quality settings retain the release reader's audit validation and disabled mode. */
function releaseServices(services: Services, options: Record<string, unknown>): Services {
  const audit = services?.audit ?? {};
  if (!plain(audit) || (audit.in !== undefined && (!Array.isArray(audit.in) || !audit.in.every((scope: unknown) => typeof scope === 'string'))) || (audit.omitDev !== undefined && typeof audit.omitDev !== 'boolean')) throw refusal(RELEASE_CODE, 'services.audit must be a mapping with a string-list in and boolean omitDev');
  const quality = qualityServices({ services }, options);
  if (audit.mode === 'disabled') quality.audit = null;
  return quality;
}

/** The shared audit settings preserve release scope, level and development-dependency selection. */
function auditGate(audit: Services): Gate | null {
  if (!audit || !audit.in.includes('release-gate')) return null;
  if (!['info', 'low', 'moderate', 'high', 'critical'].includes(audit.level)) throw refusal(RELEASE_CODE, 'services.audit.level must be an npm audit level');
  // The same command as the managed CI step (`starci app audit`, which judges the report against the audit exceptions), so the release gate and CI never disagree.
  return { name: 'audit', command: ['npx', '--no-install', 'starci', 'app', 'audit', ...(audit.omitDev ? ['--omit-dev'] : []), `--level=${audit.level}`], summary: null, env: {} };
}

/** The CI execution copy is job-local; a native owner run opens the selected product credential only when executed. */
export function sonarGate(services: Services, ctx: VerbContext, execute: boolean): Gate {
  const env = ctx.env;
  const configured = services?.sonar;
  let sonar = configured?.provider === 'sonarcloud' ? { ...configured, host: configured.host || 'https://sonarcloud.io' } : configured;
  const tokenName = sonar?.token;
  if (!sonar || !ENV_KEY.test(tokenName)) throw refusal('RELEASE_SONAR_UNAVAILABLE', 'declare an enabled services.sonar host and ci.token selector');
  let token: string | undefined;
  let privateHost: string | undefined;
  if (env.GITHUB_ACTIONS === 'true') {
    token = env[tokenName];
    if (!token) throw refusal('RELEASE_SONAR_UNAVAILABLE', 'the declared Sonar CI execution copy is missing');
    if (sonar.hostCredential) {
      privateHost = env[sonar.hostVar || 'SONAR_HOST_URL'];
      sonar = { ...sonar, host: privateHost ?? null, privateHost: true };
    }
  } else {
    const doc = services.declaration;
    const repository = repositoryName(ctx.cwd, { env: identityQueryEnvironment(env, serviceCredentialNames(doc)) });
    const selected = serviceBindings(doc, repository);
    const binding = selected.bindings.find((item) => item.service === 'sonar' && item.name === tokenName);
    if (selected.problems.length || !binding) throw refusal('RELEASE_SONAR_UNAVAILABLE', 'declare one explicit Sonar project credential binding in this product');
    try {
      serviceCredentialFile(ctx.cwd, binding);
      if (execute) token = serviceCredentialValue(ctx.cwd, binding, ctx.sops);
      if (sonar.hostCredential) {
        const endpoint = projectServiceCredential(doc, 'sonar', sonar.hostCredential, repository);
        if (!endpoint) throw new Error('invalid endpoint reference');
        serviceCredentialFile(ctx.cwd, endpoint);
        if (execute) privateHost = serviceCredentialValue(ctx.cwd, endpoint, ctx.sops);
        sonar = { ...sonar, host: privateHost ?? null, privateHost: true };
      }
    } catch { throw refusal('RELEASE_SONAR_UNAVAILABLE', 'the selected Sonar project custody is missing or cannot be opened'); }
  }
  if (!sonar.host && !(sonar.hostCredential && !execute)) throw refusal('RELEASE_SONAR_UNAVAILABLE', 'the declared Sonar connection URL is missing');
  if (sonar.host) {
    try { const url = new URL(sonar.host); if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('invalid URL'); }
    catch { throw refusal('RELEASE_SONAR_UNAVAILABLE', 'the Sonar connection must be HTTP(S), with login kept in separate sealed credential keys'); }
  }
  const command: string[] = ['npx', '--yes', '@sonar/scan@4.3.0', ...(sonar.privateHost ? [] : [`-Dsonar.host.url=${sonar.host}`])];
  if (sonar.projectKey) command.push(`-Dsonar.projectKey=${sonar.projectKey}`);
  const organization = sonar.organization ?? (sonar.organizationVar ? env[sonar.organizationVar] : null);
  if (organization) command.push(`-Dsonar.organization=${organization}`);
  if (!command.every((word) => TOKEN.test(word))) throw refusal('RELEASE_SONAR_UNAVAILABLE', 'Sonar host and organization must be plain command arguments');
  return { name: 'sonar', command, summary: null, env: { ...(token === undefined ? {} : { SONAR_TOKEN: token }), ...(privateHost ? { SONAR_HOST_URL: privateHost } : {}) }, provider: sonar,
    credentialNames: [...new Set(['SONAR_TOKEN', tokenName, ...serviceCredentialNames(services.declaration), ...(sonar.hostCredential ? ['SONAR_HOST_URL', sonar.hostVar] : [])].filter((name): name is string => typeof name === 'string'))] };
}

function gateProblems(entry: Record<string, any>, at: string, seen: ReadonlySet<string>): string[] { // reason: a gate entry of the YAML-parsed release block
  const found: string[] = [];
  for (const key of Object.keys(entry)) if (!GATE_FIELDS.has(key)) found.push(`${at}.${key}: is not a field of a gate`);
  if (typeof entry.name !== 'string' || !GATE_NAME.test(entry.name)) found.push(`${at}.name: must match ${GATE_NAME}`);
  else if (seen.has(entry.name)) found.push(`${at}.name: ${entry.name} is declared twice`);
  const command = entry.command;
  if (!Array.isArray(command) || command.length === 0 || !command.every((word: unknown) => typeof word === 'string' && TOKEN.test(word))) found.push(`${at}.command: must be a non-empty list of plain words (no shell strings)`);
  if (entry.summary !== undefined && entry.summary !== 'jest') found.push(`${at}.summary: must be jest`);
  const env = entry.env ?? {};
  if (!plain(env) || !Object.entries(env).every(([key, value]) => ENV_KEY.test(key) && typeof value === 'string')) found.push(`${at}.env: must map UPPER_CASE names to string values`);
  return found;
}

function gatesOf(list: unknown, problems: string[]): Gate[] {
  if (!Array.isArray(list) || list.length === 0) {
    problems.push('release.gates: must be a non-empty list');
    return [];
  }
  const seen = new Set<string>();
  const gates: Gate[] = [];
  list.forEach((entry: any, index: number) => { // reason: gate entries of the YAML-parsed release block
    const at = `release.gates[${index}]`;
    const found = plain(entry) ? gateProblems(entry, at, seen) : [`${at}: must be a mapping`];
    problems.push(...found);
    if (found.length === 0) {
      seen.add(entry.name);
      gates.push({ name: entry.name, command: entry.command, summary: entry.summary ?? null, env: entry.env ?? {} });
    }
  });
  return gates;
}

/** Judges the optional `release:` block. Absence is fine (defaults). Returns { config } or { problems }. */
export function normalizeRelease(block: unknown, scripts: Record<string, unknown> | undefined = {}, services: Services = {}, options: { example?: boolean; entities?: boolean; repository?: string } = {}): { config: ReleaseConfig; problems?: undefined } | { config?: undefined; problems: string[] } {
  const given = block ?? {};
  if (!plain(given)) return { problems: ['release: must be a mapping'] };
  const raw: Record<string, any> = given; // reason: the release block is YAML parsed from disk; every field is judged below
  const problems: string[] = [];
  for (const key of Object.keys(raw)) {
    if (!FIELDS.has(key)) problems.push(`release.${key}: is not a field of the release block`);
  }
  const tagPrefix = raw.tagPrefix ?? 'v';
  const defaultBranch = raw.defaultBranch ?? 'main';
  // The candidate CI of `release push` is an app's choice and off by default; the local gate never is.
  const requireCi = raw.requireCi ?? false;
  if (typeof tagPrefix !== 'string' || !PREFIX.test(tagPrefix)) problems.push(`release.tagPrefix: must match ${PREFIX}`);
  if (!refName(defaultBranch)) problems.push(`release.defaultBranch: must match ${REF_NAME}`);
  if (typeof requireCi !== 'boolean') problems.push('release.requireCi: must be true or false');
  const quality = releaseServices(services, options);
  const audit = auditGate(quality.audit);
  const gates = raw.gates === undefined ? defaultGates(scripts, audit, options.entities === true) : gatesOf(raw.gates, problems);
  if (raw.gates !== undefined && audit && !gates.some((gate) => gate.name === 'audit')) gates.push(audit);
  if (raw.gates !== undefined && options.entities === true && !gates.some((gate) => gate.name === DB_DRIFT.name)) gates.push(DB_DRIFT);
  return problems.length === 0 ? { config: { gates, tagPrefix, defaultBranch, requireCi, services: quality } } : { problems };
}

/* ---- git through the seam */

/** Runs git in the app root; a missing git or (unless allowFail) a non-zero exit is a failure whose message names the first stderr line. */
export function git(ctx: VerbContext, args: string[], { allowFail = false }: { allowFail?: boolean } = {}): GitResult {
  const run = tool(ctx, 'git', args, { cwd: ctx.cwd, env: ctx.env });
  if (run.error) throw failure('RELEASE_GIT_MISSING', `cannot run git (${run.error.message})`);
  if (run.status !== 0 && !allowFail) throw failure('RELEASE_GIT_FAILED', `git ${args.slice(0, 2).join(' ')}: ${firstLine(run.stderr)}`);
  return { code: run.status, stdout: String(run.stdout ?? '').trim(), stderr: String(run.stderr ?? '') };
}

/** The directory that holds the L4 records: <git common dir>/starci-release. */
export const releaseDir = (ctx: VerbContext): string => path.join(path.resolve(ctx.cwd, git(ctx, ['rev-parse', '--git-common-dir']).stdout), 'starci-release');

/** Annotated tags `<prefix><digit>*` that point at HEAD (lightweight tags do not count: the hook ignores them). */
export function annotatedOnHead(ctx: VerbContext, prefix: string): string[] {
  const names: string[] = lines(git(ctx, ['tag', '--points-at', 'HEAD', '--list', `${prefix}[0-9]*`]).stdout);
  return names.filter((name) => git(ctx, ['cat-file', '-t', `refs/tags/${name}`], { allowFail: true }).stdout === 'tag');
}

/** Every tag on HEAD whose name ends in a version, annotated or not, under any prefix: a release commit carries exactly one. */
const versionTagsOnHead = (ctx: VerbContext): string[] => lines(git(ctx, ['tag', '--points-at', 'HEAD']).stdout).filter((name: string) => /[0-9]+[.][0-9]+[.][0-9]+$/u.test(name));

/** The rewrittenBy predicate of the app's slots: true for a path a dev server writes (hfs slots `rewrittenBy`); without a readable hfs.json, for none. */
function rewrittenByDevServer(root: string): (file: string) => boolean {
  let hfs: any; // reason: openHfs is the slot machine of the app's hfs.json (runtime/scripts/hfs/slots.mts)
  try { hfs = openHfs({ repoRoot: root }); } catch { return () => false; }
  return (file: string) => typeof hfs.slotOf(file)?.rewrittenBy === 'string';
}

/**
 * The paths that make the tree dirty: every changed tracked path and every untracked one, except an untracked file the app's slots declare a dev
 * server rewrites (`rewrittenBy`, e.g. the AGENTS.md `next dev` writes): that one is known generated output, never a change of the release.
 */
export function dirtyPaths(ctx: VerbContext): string[] {
  const rewritten = rewrittenByDevServer(ctx.cwd);
  return (lines(git(ctx, ['status', '--porcelain', '--untracked-files=all']).stdout) as string[])
    .filter((line) => !(line.startsWith('?? ') && rewritten(line.slice(3).replace(/^"|"$/gu, ''))));
}

/** Tag names that exist locally or on the remote. */
function takenTags(ctx: VerbContext, prefix: string, remote: string): Set<string> {
  const local: string[] = lines(git(ctx, ['tag', '--list', `${prefix}*`]).stdout);
  const listed: string[] = lines(git(ctx, ['ls-remote', '--tags', remote], { allowFail: true }).stdout);
  const remoteNames = listed.map((line) => line.split('refs/tags/')[1]?.replace(/\^\{\}$/u, '')).filter((name): name is string => Boolean(name));
  return new Set([...local, ...remoteNames]);
}

/** The tag this release uses is `<prefix><package version>`; its state is on-head (reused), free (will be created) or taken (exists on another commit). */
function chooseTag(ctx: VerbContext, config: ReleaseConfig, { prefix, remote }: { prefix: string; remote: string }): ChosenTag {
  const tag = `${prefix}${config.version}`;
  if (annotatedOnHead(ctx, prefix).includes(tag)) return { tag, state: 'on-head' };
  return { tag, state: takenTags(ctx, prefix, remote).has(tag) ? 'taken' : 'free' };
}

/* ---- gate results */

const sha256 = (file: string): string => createHash('sha256').update(fs.readFileSync(file)).digest('hex');

const lineAfter = (text: string, label: string): string | null => {
  const found = text.split('\n').find((line) => line.startsWith(label));
  return found === undefined ? null : found.slice(label.length).trim();
};

/** The jest summary lines of a log: { suites, failedSuites, tests, failed, passed } or null when jest printed none. */
function jestSummary(text: string): { suites: number; failedSuites: number; tests: number; failed: number; passed: number } | null {
  const suites = lineAfter(text, 'Test Suites:');
  const tests = lineAfter(text, 'Tests:');
  if (suites === null || tests === null) return null;
  const count = (line: string, word: string): number => Number(new RegExp(String.raw`(\d+) ${word}`, 'u').exec(line)?.[1] ?? 0);
  return {
    suites: count(suites, 'total'), failedSuites: count(suites, 'failed'),
    tests: count(tests, 'total'), failed: count(tests, 'failed'), passed: count(tests, 'passed'),
  };
}

/** Judges a jest-style gate from its log: green needs suites that all passed, every test passed and no coverage threshold miss. */
function judgeJest(text: string): { pass: boolean; detail: string; summary: ReturnType<typeof jestSummary>; misses: number } {
  const summary = jestSummary(text);
  const misses = (text.match(THRESHOLD_MISS) ?? []).length;
  if (!summary) return { pass: false, detail: 'no jest summary in the log', summary: null, misses };
  const pass = summary.suites > 0 && summary.failedSuites === 0 && summary.failed === 0 && summary.passed === summary.tests && misses === 0;
  const detail = `suites ${summary.suites - summary.failedSuites}/${summary.suites}, tests ${summary.passed}/${summary.tests}, coverage-threshold misses ${misses}`;
  return { pass, detail, summary, misses };
}

/** [command, args] to start an argv; on Windows npm and npx are .cmd files, so they start through cmd.exe (words are validated, never a shell string). */
export function launch(argv: readonly string[], platform: string): [string, string[]] {
  if (platform === 'win32' && WRAPPED.has(argv[0] as string)) return ['cmd.exe', ['/d', '/s', '/c', ...argv]];
  return [argv[0] as string, argv.slice(1)];
}

/** Sonar availability is public and bounded; HTTP uses the existing injected fetch seam. An unreachable host is a red row: Sonar is required. */
async function sonarAvailability(ctx: VerbContext, gate: Gate): Promise<{ pass: false; detail: string } | null> {
  const sonar = gate.provider;
  if (!sonar) return null;
  let up = false;
  try {
    const response = await ctx.fetch(sonar.host.replace(/\/$/u, '') + '/api/system/status', { signal: AbortSignal.timeout(10000) });
    up = response.ok && ((await response.json()) as { status?: string }).status === 'UP';
  } catch { up = false; }
  if (up) return null;
  return { pass: false, detail: `${SONAR_UNREACHABLE}: ${sonar.privateHost ? 'the declared private host' : sonar.host} did not report UP within ten seconds` };
}

/** An unreachable Sonar host stays a red row with a real log and no scan invocation. */
export async function runAvailableGate(ctx: VerbContext, gate: Gate, options: RunOptions): Promise<GateRow> {
  const availability = await sonarAvailability(ctx, gate);
  const log = path.join(options.dir, `${gate.name}.log`);
  if (!availability) {
    if (!gate.provider) return runGate(ctx, gate, options);
    // The scanner imports the app's declared external issues report: produce it first with the app's own lint, as the managed CI does.
    const started = ctx.now();
    const lint = produceLintReports(ctx, { launch, platform: options.platform, env: withoutCredentials(ctx.env, options.credentialNames) });
    if (lint.pass) return judgeQualityGate(ctx, gate, await runGate(ctx, gate, { ...options, preface: lint.text }));
    fs.writeFileSync(log, lint.text);
    return { name: gate.name, command: gate.command.join(' '), pass: false, detail: 'lint report failed (see log)', seconds: Math.round((ctx.now() - started) / 1000),
      summary: null, log: path.resolve(log), logSha256: sha256(log), env: Object.keys(gate.env) };
  }
  fs.writeFileSync(log, availability.detail + '\n');
  return { name: gate.name, command: gate.command.join(' '), ...availability, seconds: 0,
    summary: null, log: path.resolve(log), logSha256: sha256(log), env: Object.keys(gate.env) };
}

/**
 * A scanner that exited 0 only uploaded its report: the row passes when the server's quality gate of that analysis is OK
 * (sonar-quality-gate.mts). The verdict replaces the row's detail and is appended to its log; the row's time includes the wait.
 */
async function judgeQualityGate(ctx: VerbContext, gate: Gate, row: GateRow): Promise<GateRow> {
  if (!row.pass) return row;
  const started = ctx.now();
  const verdict = await sonarQualityGate(ctx, { cwd: ctx.cwd, host: gate.provider.host, token: gate.env.SONAR_TOKEN as string });
  const detail = redactGateText(gate, verdict.detail);
  const failed = (verdict.conditions ?? []).map((line: string) => `  failed: ${redactGateText(gate, line)}\n`).join('');
  fs.appendFileSync(row.log as string, `\nquality gate: ${detail}\n${failed}`);
  return { ...row, pass: verdict.pass, detail, seconds: (row.seconds as number) + Math.round((ctx.now() - started) / 1000), logSha256: sha256(row.log as string) };
}

/** Scanner output and the later server verdict share one redaction boundary. */
function redactGateText(gate: Gate, text: string): string {
  const values = gate.provider ? [gate.env.SONAR_TOKEN, ...(gate.provider.privateHost ? [gate.env.SONAR_HOST_URL] : [])].filter((value): value is string => Boolean(value)) : [];
  return values.reduce((redacted, value) => redacted.replaceAll(value, '[REDACTED]'), text);
}

export const withoutCredentials = (values: Record<string, string | undefined> | undefined, credentialNames: readonly string[]): Record<string, string | undefined> => {
  const selected = new Set([...credentialNames, 'SOPS_AGE_KEY', 'SOPS_AGE_KEY_FILE'].map((name) => name.toUpperCase()));
  return Object.fromEntries(Object.entries(values ?? {}).filter(([key]) => !selected.has(key.toUpperCase())));
};

/**
 * Runs a row's command. A heavy command (`heavyKindOf`) goes through the runner the CLI hands in (`ctx.heavy`: the one pool of the host, the heap caps of its
 * kind in NODE_OPTIONS and, for a test run, its workers and their heap), and one that was only measured is no row's verdict (`judgedRun`); an orchestrator (`starci` verbs govern their own steps)
 * and a registry call run as plain children. Without a governor (@starci/hfs run on its own, a spec) every row is a plain child.
 */
async function execute(ctx: VerbContext, gate: Gate, argv: { command: string; args: string[] }, env: NodeJS.ProcessEnv): Promise<SpawnResult> {
  const kind = ctx.heavy ? heavyKindOf(gate) : null;
  if (kind === null || !ctx.heavy) return tool(ctx, argv.command, argv.args, { cwd: ctx.cwd, env });
  const label = `release gate ${gate.name}`;
  return judgedRun(await ctx.heavy({ kind, label, cwd: ctx.cwd, argv: [argv.command, ...argv.args], env }), label);
}

export async function runGate(ctx: VerbContext, gate: Gate, { dir, platform, credentialNames, preface = '', fresh = false, freshFamilies = [] }: RunOptions): Promise<GateRow> {
  const log = path.join(dir, `${gate.name}.log`);
  const started = ctx.now();
  const [command, args] = launch([...rowCommand(gate.command, fresh, freshFamilies)], platform);
  // The native scanner alone consumes Sonar credentials; ordinary gates cannot inherit or reintroduce them.
  const env = { ...ctx.env, ...(gate.provider ? gate.env : withoutCredentials(gate.env, credentialNames)) };
  const run = await execute(ctx, gate, { command, args }, env);
  const output = `${run.stdout ?? ''}${run.stderr ?? ''}`;
  const text = redactGateText(gate, output);
  fs.writeFileSync(log, preface + text);
  const verdict = judgeVerdict(run, gate, text);
  verdict.detail = redactGateText(gate, verdict.detail);
  const seconds = Math.round((ctx.now() - started) / 1000);
  return {
    name: gate.name, command: gate.command.join(' '), pass: verdict.pass, detail: verdict.detail, seconds,
    summary: verdict.summary ?? null, log: path.resolve(log), logSha256: sha256(log), env: Object.keys(gate.env),
  };
}

function judgeVerdict(run: SpawnResult, gate: Gate, text: string): { pass: boolean; detail: string; summary?: unknown } {
  if (run.error) return { pass: false, detail: `cannot run (${run.error.message})` };
  if (run.status !== 0) return { pass: false, detail: `exit ${run.status}` };
  if (gate.summary === 'jest') return judgeJest(text);
  return { pass: true, detail: 'exit 0' };
}

/* ---- the gate */

function sourceProblem(ctx: VerbContext, source: string, head: string): string | null {
  if (source === 'HEAD') return null;
  if (!refName(source)) return `--sha ${source} is not a ref name`;
  const resolved = git(ctx, ['rev-parse', '--verify', `${source}^{commit}`], { allowFail: true });
  if (resolved.code !== 0) return `cannot resolve --sha ${source}`;
  if (resolved.stdout !== head) return `--sha ${source} is ${resolved.stdout.slice(0, 10)} but HEAD is ${head.slice(0, 10)}: the hook and the L4 record are about HEAD; check the candidate out first`;
  return null;
}

function tagLine({ tag, state }: ChosenTag): string {
  if (state === 'on-head') return `tag            ${tag} (annotated, already on HEAD)`;
  if (state === 'taken') return `tag            ${tag} (TAKEN by another commit)`;
  return `tag            ${tag} (free: will be created, annotated)`;
}

/** Everything that can be known without running a gate: the facts, the red preconditions and the lines that describe them. */
export function inspect(ctx: VerbContext, config: ReleaseConfig, options: { source?: string | boolean | undefined; tagPrefix?: string | boolean | undefined }): Facts {
  const head = git(ctx, ['rev-parse', 'HEAD']).stdout;
  const branch = git(ctx, ['rev-parse', '--abbrev-ref', 'HEAD'], { allowFail: true }).stdout;
  const out = [`checkout       ${ctx.cwd}`, `HEAD           ${head} (${branch})`];
  const red: string[] = [];
  const problem = sourceProblem(ctx, (options.source ?? 'HEAD') as string, head);
  if (problem) red.push(problem);
  const dirty = dirtyPaths(ctx);
  if (dirty.length > 0) red.push(`working tree is not clean (${dirty.length} path(s), first: ${(dirty[0] as string).slice(0, 100)}): the record would vouch for files that are not in HEAD`);
  else out.push('worktree       clean');
  const prefix = (options.tagPrefix ?? config.tagPrefix) as string;
  if (!PREFIX.test(prefix)) throw refusal('RELEASE_USAGE', `--tag-prefix must match ${PREFIX}`);
  const chosen = chooseTag(ctx, config, { prefix, remote: 'origin' });
  if (chosen.state === 'taken') red.push(`tag ${chosen.tag} already exists on another commit (local or remote)`);
  const stray = versionTagsOnHead(ctx).filter((name) => name !== chosen.tag);
  if (stray.length > 0) red.push(`HEAD already carries the release tag ${stray[0]} but package.json version ${config.version} gives ${chosen.tag}: a release commit carries exactly one tag, so set the version to match the tag or release a new commit`);
  out.push(tagLine(chosen));
  return { head, chosen, red, out };
}

/** What the plan says a row does: reuses the `app-check` verdict, or runs (and how). */
function dispositionOf(gate: Gate, appCheck: Gate | undefined): string {
  const covered = appCheck && appCheck !== gate ? coveredBy(gate) : null;
  if (covered) return `reuses the ${appCheck?.name} verdict, runs no command: ${covered.family}${covered.needsDatabase ? `; runs governed instead when ${appCheck?.name} had no database (${DATABASE_SKIPPED})` : ''}`;
  if (appCheck === gate) return 'runs: app check governs each of its own steps';
  const kind = heavyKindOf(gate);
  if (kind === null) return 'runs as a plain child: it is no heavy command';
  return `runs, governed (heavy slot, kind ${kind}: heap caps${kind === 'test' ? ', worker sizing' : ''})`;
}

function planLines(config: ReleaseConfig, facts: Facts, dir: string, recordPath: string): string[] {
  const out = [`L4 record      ${recordPath}`, `logs           ${dir}`, '', 'gates (every gate must pass, in this order):'];
  const appCheck = config.gates.find((gate) => isAppCheck(gate.command));
  for (const gate of config.gates) {
    const summary = gate.summary ? ` (summary: ${gate.summary})` : '';
    const teardown = gate.teardownOf ? ` (teardown of ${gate.teardownOf}: runs whenever it ran)` : '';
    out.push(`  ${gate.name.padEnd(17)} ${gate.command.join(' ')}${summary}${teardown}  [${dispositionOf(gate, appCheck)}]`);
  }
  out.push(`then: write ${path.basename(recordPath)} and \`git tag -a ${facts.chosen.tag}\` on ${facts.head.slice(0, 10)}; push it with \`starci app release push\`.`);
  return out;
}

/**
 * The gate each default release row belongs to, for the gates an app declares off (`gates` of the declaration, PROJECT-LINT-4). The rows of hfs, secrets and db gates (`db-lint`,
 * `db-drift`) are never here: they always run. The `app-check` row runs `app check --env prod`, which reads the same declaration, so it follows it by itself.
 */
const ROW_GATE: ReadonlyMap<string, ProfileGate> = new Map<string, ProfileGate>([
  ['format-check', 'format'], ['typecheck', 'types'], ['lint', 'lint'], ['test', 'test'], ['test-integration', 'test'], ['test-e2e', 'test'], ['test-contract', 'test'],
  ['audit', 'audit'], ['sonar', 'sonar'], ['build-be', 'build'], ['build-fe', 'build'],
]);
/** What a release does with a declared-off gate: it drops the rows of the gate, except the build rows, which always run (an image cannot be made without a build). */
export function offRows(cwd: string, env: NodeJS.ProcessEnv): { dropped: Map<string, string>; lines: string[]; entries: { gate: string; reason: string }[] } {
  const declared = activeProfile(cwd, env).declaredOff;
  const dropped = new Map<string, string>();
  const lines: string[] = [];
  for (const [name, gate] of ROW_GATE) {
    const reason = declared[gate];
    if (reason === undefined || gate === 'build') continue;
    dropped.set(name, reason);
  }
  for (const [gate, reason] of Object.entries(declared)) lines.push(gate === 'build'
    ? `build: off (declared: ${reason}), but a release builds the image: the build rows run`
    : `${gate}: off (declared: ${reason}), its rows do not run and are not counted as passed`);
  return { dropped, lines, entries: Object.entries(declared).map(([gate, reason]) => ({ gate, reason })) };
}

/** The committed check cache folder of an app (contexts/project/check-cache.md). */
const CACHE_FOLDER = '.starcistacks/cache/';
/** The path of one porcelain line, read past its status code whatever its leading blank (git's output may arrive trimmed). */
const porcelainPath = (line: string): string => (/^ ?\S{1,2} +(.*)$/u.exec(line.trimEnd())?.[1] ?? '').replace(/^"|"$/gu, '');

export function assertUnmoved(ctx: VerbContext, head: string): void {
  const now = git(ctx, ['rev-parse', 'HEAD']).stdout;
  if (now !== head) throw failure('RELEASE_HEAD_MOVED', `HEAD moved during the gates (${head.slice(0, 10)} -> ${now.slice(0, 10)}). No record.`);
  const dirty = dirtyPaths(ctx);
  // Only check cache records: the release commit does not carry a warm cache, and a record committed on it could not be released (main moves only to a commit on dev).
  if (dirty.length > 0 && dirty.every((line) => porcelainPath(line).startsWith(CACHE_FOLDER))) throw failure('RELEASE_TREE_DIRTY', `the gates wrote ${dirty.length} check cache record(s) (first: ${porcelainPath(dirty[0] as string).slice(0, 100)}): the release commit does not carry a warm check cache. Cut it with \`starci app check --release --execute\` from a checkout at dev's tip, which commits the records and lands them on dev before the gates. No record.`);
  if (dirty.length > 0) throw failure('RELEASE_TREE_DIRTY', `the gates left ${dirty.length} changed or untracked path(s) (first: ${(dirty[0] as string).slice(0, 100)}): generated files differ from HEAD. Commit or ignore them properly, then rerun. No record.`);
}

function writeRecord(ctx: VerbContext, { head, tag, results, recordPath, requireCi, promotedFrom = null, gatesOff = [], cache = null }: { head: string; tag: string; results: GateRow[]; recordPath: string; requireCi: boolean; promotedFrom?: Record<string, unknown> | null; gatesOff?: { gate: string; reason: string }[]; cache?: CachePlan['cache'] | null }): void {
  const record = {
    schema: 'starci-app-l4-record/1', head, tag, createdAt: new Date(ctx.now()).toISOString(), producedBy: 'starci app check --release',
    note: 'Every gate passed on a clean HEAD; every entry links its log and sha256.',
    ci: requireCi === true ? { required: true, note: 'starci app release push waits for the candidate CI of this sha (release.requireCi=true)' } : { required: false, note: CI_NOT_REQUIRED },
    ...(promotedFrom ? { promotedFrom } : {}),
    // A gate the app declares off is named in the record with its reason, never counted among the gates that passed.
    ...(gatesOff.length > 0 ? { gatesOff } : {}),
    // Whether the app-check row reused the committed cache (diff) or recomputed every family (fresh), and why.
    ...(cache ? { cache } : {}),
    gates: results,
  };
  fs.mkdirSync(path.dirname(recordPath), { recursive: true });
  fs.writeFileSync(recordPath, `${JSON.stringify(record, null, 2)}\n`);
}

/**
 * The row a covered gate takes from the green `app-check` row before it in the same run (same sha: the run is one clean HEAD, `assertUnmoved` judges it
 * stays): it runs nothing and carries that row's log, so the L4 record says which verdict it stands on. Null when the gate is no covered row, no
 * `app-check` row came green before it, or (the drift row) `app check` had no database to judge it on, and the gate then runs.
 * The row is not entered in the head's rows (`recordRow`): that file keeps rows that ran their own command, which an urgent push may reuse.
 */
function reuseRow(gate: Gate, results: readonly GateRow[], head: string): GateRow | null {
  const covered = coveredBy(gate);
  const source = results.find((row) => row.pass && row.reusedFrom === undefined && row.command !== null && row.command === APP_CHECK_COMMAND.join(' ') && row.log !== null);
  if (!covered || !source || source.log === null) return null;
  if (covered.needsDatabase && fs.readFileSync(source.log, 'utf8').includes(DATABASE_SKIPPED)) return null;
  const detail = `reused from ${source.name} (${covered.family}), no command run`;
  return { name: gate.name, command: gate.command.join(' '), pass: true, detail, seconds: 0, summary: null, log: source.log, logSha256: source.logSha256, env: [],
    reused: true, note: `judged by the ${source.name} row of this run on ${head.slice(0, 12)}: ${covered.family}`, reusedFrom: { gate: source.name, head, command: source.command, log: source.log, logSha256: source.logSha256 } };
}

/**
 * Gates run sequentially because each failure prevents subsequent commands and record creation. A teardown row (`teardownOf`) is the exception: it runs
 * whenever the row it tears down ran, red or green, so a red row never leaves a started service behind; its own verdict counts like any row's.
 */
async function runAll(ctx: VerbContext, config: ReleaseConfig, options: RunOptions & { common: string; head: string }): Promise<GateRow[]> {
  fs.mkdirSync(options.dir, { recursive: true });
  return config.gates.reduce<Promise<GateRow[]>>(async (pending, gate) => {
    const results = await pending;
    if (results.some((result) => !result.pass) && !(gate.teardownOf && results.some((result) => result.name === gate.teardownOf))) return results;
    const reused = reuseRow(gate, results, options.head);
    if (reused) return [...results, reused];
    const result = await runAvailableGate(ctx, gate, options);
    recordRow(options.common, options.head, result);
    return [...results, result];
  }, Promise.resolve([]));
}

export function summaryOf(result: GateRow): string {
  return `${result.pass ? 'PASS' : 'FAIL'} ${result.name} (${result.detail}, ${result.seconds}s) log ${result.log}`;
}

/** A line of the gate's report: a reused row says so and names the record it stands on. */
const reportLine = (result: GateRow): string => (result.reusedFrom ? `REUSED ${result.name} (${result.detail}) log ${result.reusedFrom.log}` : summaryOf(result));

/**
 * The urgent release a back-fill judges: `tag` must name HEAD (the back-fill runs on the very commit that shipped, never a re-release) and HEAD must
 * carry an urgent record of that tag. Returns the record; refuses otherwise.
 */
function backfillTarget(ctx: VerbContext, common: string, tag: string, head: string): Record<string, any> { // reason: the urgent record is JSON read from disk (records.mjs readUrgent)
  if (!refName(tag)) throw refusal('RELEASE_USAGE', `--backfill ${tag} is not a tag name`);
  const resolved = git(ctx, ['rev-parse', '--verify', '--quiet', `refs/tags/${tag}^{commit}`], { allowFail: true });
  if (resolved.code !== 0 || resolved.stdout === '') throw refusal('RELEASE_BACKFILL_TAG_UNKNOWN', `no tag ${tag} in this repository`);
  if (resolved.stdout !== head) throw refusal('RELEASE_BACKFILL_NOT_ON_TAG', `${tag} is ${resolved.stdout.slice(0, 10)} but HEAD is ${head.slice(0, 10)}: run the back-fill in a clean checkout of the tag (git worktree add --detach <dir> ${tag}), so the full gate judges exactly what shipped`);
  const urgent = readUrgent(common, head);
  if (!urgent || urgent.tag !== tag) throw refusal('RELEASE_BACKFILL_NOT_URGENT', `${tag} has no urgent record on ${head.slice(0, 10)}: only a release pushed with release push --urgent is back-filled`);
  return urgent;
}

/** A red back-fill: the urgent record keeps the verdict and the fix ticket (kind verify) the harness opened; nothing on the remote or on prod changes. */
function backfillRed(ctx: VerbContext, { common, urgent, failed, openTicket }: { common: string; urgent: Record<string, any>; failed: GateRow[]; openTicket: unknown }): { said: string; ticket: unknown } { // reason: urgent record JSON
  const names = failed.map((item) => item.name);
  const title = `RELEASE_BACKFILL_RED: the back-fill of urgent release ${urgent.tag} (${urgent.head.slice(0, 12)}) is red at ${names.join(', ')}`;
  const tail = failed.map((item) => `${item.name}: ${item.detail} (log ${item.log})`).join('\n');
  const ticket = typeof openTicket === 'function' ? (openTicket as (ticket: Record<string, unknown>) => unknown)({ title, tail, code: 'RELEASE_BACKFILL_RED', tag: urgent.tag, head: urgent.head }) : null;
  writeUrgent(common, { ...urgent, backfill: { state: 'red', at: new Date(ctx.now()).toISOString(), failed: names, ticket: ticket ?? null } });
  const said = ticket
    ? `back-fill red: fix ticket ${ticket} opened (kind verify); ${urgent.tag} stays an urgent release and nothing on the remote or on prod changed`
    : `back-fill red: no ticket queue in this run (run it through the starci CLI to open one); ${urgent.tag} stays an urgent release and nothing on the remote or on prod changed`;
  return { said, ticket: ticket ?? null };
}

/** What a release check does with the committed cache: `diff` reuses the trusted records, `fresh` recomputes every family; `because` says why. */
export interface CachePlan {
  readonly fresh: boolean;
  /** The families a partial trust runs fresh (`partial`); empty otherwise. */
  readonly freshFamilies: readonly string[];
  readonly line: string;
  readonly cache: { readonly use: 'diff' | 'partial' | 'fresh'; readonly because: 'verify-green' | 'verify-partial' | 'asked' | 'verify-locked' | 'verify-unread'; readonly verify: string | null; readonly families?: readonly string[] };
}

/** The plan line `--full` adds: it is accepted, and it changes nothing. */
export const FULL_NOTE = 'full           --full changes nothing: the release check always runs every row, and it no longer means --fresh (pass --fresh to recompute every family)';

/**
 * The cache use of one release check (contexts/project/check-cache.md "The release"): `--fresh` recomputes every family and reads no verify; else the verify
 * lock decides: open (green, or no verify yet) reuses the committed records diff-only, locked or unread runs fresh, never refuses.
 */
export function cachePlan(ctx: VerbContext, defaultBranch: string, head: string, options: { fresh?: boolean; readLock?: (ctx: VerbContext, defaultBranch: string, sha?: string) => VerifyLock }): CachePlan {
  if (options.fresh === true) return { fresh: true, freshFamilies: [], line: 'cache          fresh (--fresh): the app-check row runs `app check --env prod --fresh` (every family recomputed, the records rewritten); the rows it covers reuse that verdict', cache: { use: 'fresh', because: 'asked', verify: null } };
  const lock = (options.readLock ?? readVerifyLock)(ctx, defaultBranch, head);
  if (lock.state === 'partial') return { fresh: false, freshFamilies: lock.distrust ?? [], line: `cache          diff-only against the committed cache except ${(lock.distrust ?? []).join(', ')}, which run fresh (\`--fresh-gate\`); ${lock.line}`, cache: { use: 'partial', because: 'verify-partial', verify: lock.line, families: lock.distrust ?? [] } };
  if (lock.state === 'open') return { fresh: false, freshFamilies: [], line: `cache          diff-only against the committed cache; ${lock.line}`, cache: { use: 'diff', because: 'verify-green', verify: lock.line } };
  return { fresh: true, freshFamilies: [], line: `cache          fresh, the committed cache is not trusted: ${lock.line}; the app-check row runs \`app check --env prod --fresh\` and the rows it covers reuse that verdict`,
    cache: { use: 'fresh', because: lock.state === 'locked' ? 'verify-locked' : 'verify-unread', verify: lock.line } };
}

/**
 * `starci app check --release` (the deprecated `starci app release gate` runs it too): dry run prints the preconditions, the gate list, the head and the tag; --execute runs every gate and, only if required gates pass,
 * writes the L4 record and creates the annotated tag. options: { execute, source (the --sha ref), tagPrefix, platform, backfill, openTicket }.
 * With `backfill` (a tag pushed by `release push --urgent`, checked out at HEAD) the same full gate judges that commit: green writes its L4 record
 * (promotedFrom the urgent record) and marks the urgent record promoted, with no new tag and no push; red opens a fix ticket through `openTicket`.
 */
export async function releaseGate(ctx: VerbContext, config: ReleaseConfig, options: {
  execute?: boolean; source?: string | boolean | undefined; tagPrefix?: string | boolean | undefined; platform?: string; backfill?: string | boolean | undefined; openTicket?: unknown;
  fresh?: boolean; full?: boolean; readLock?: (ctx: VerbContext, defaultBranch: string, sha?: string) => VerifyLock;
} = {}): Promise<VerbResult> {
  // The gates the app declares off (PROJECT-LINT-4) are not rows of this release, each named in the plan and in the L4 record; the build rows stay.
  const off = offRows(ctx.cwd, ctx.env as NodeJS.ProcessEnv);
  // The build family also owns the CI typecheck script and scratch database drift. Its absence leaves no verdict for these release rows.
  const buildOff = off.entries.some((entry) => entry.gate === 'build');
  const gates = config.gates.filter((gate) => !off.dropped.has(gate.name));
  config = { ...config, gates: gates.map((gate) => buildOff && (ROW_GATE.get(gate.name) === 'build' || gate.name === 'db-drift' || gate.name === 'typecheck')
    ? { ...gate, runDirectly: true } : gate) };
  // Sonar is a row of the managed CI, so it is a row of the local gate whenever the app declares services.sonar; a missing token is a refusal, never a skip.
  if (config.services?.sonar && !off.dropped.has('sonar')) config = { ...config, gates: [...config.gates.filter((gate) => gate.name !== 'sonar'), sonarGate(config.services, ctx, options.execute === true)] };
  const credentialNames: string[] = config.gates.find(gate => gate.provider)?.credentialNames ?? ['SONAR_TOKEN', config.services?.sonar?.token].filter(Boolean);
  ctx = Object.create(ctx, {env: {value: withoutCredentials(ctx.env, credentialNames)}}) as VerbContext;
  // The CI verdict of a release is the candidate run of its own sha, judged by `starci app release push` (candidate-ci.mts);
  // the gate never judges the latest default-branch run.
  const facts = inspect(ctx, config, options);
  const common = releaseDir(ctx);
  const urgent = options.backfill === undefined ? null : backfillTarget(ctx, common, options.backfill as string, facts.head);
  const recordPath = l4Path(common, facts.head);
  const dir = path.join(common, facts.head.slice(0, 12));
  const plan = [...facts.out, ...planLines(config, facts, dir, recordPath), ...off.lines.map((line) => `gate ${line}`)];
  if (urgent) plan.push(`back-fill      urgent release ${urgent.tag} (${URGENT_RULING}): green promotes it to this L4 record with no new tag and no push; red opens a fix ticket and changes nothing on prod`);
  const appCheckRow = config.gates.find((gate) => isAppCheck(gate.command));
  const base = { head: facts.head, tag: facts.chosen.tag, record: recordPath, gates: config.gates.map((gate) => gate.name),
    reuses: appCheckRow ? config.gates.filter((gate) => gate !== appCheckRow && coveredBy(gate)).map((gate) => gate.name) : [], ...(urgent ? { backfill: urgent.tag } : {}) };
  if (urgent?.backfill?.state === 'promoted') return { ok: true, lines: [...plan, `back-fill already promoted ${urgent.tag} to ${urgent.backfill.l4}. Nothing to do.`], data: { ...base, red: [], executed: false, promoted: true } };
  if (facts.red.length > 0) return { ok: false, lines: [...plan, ...facts.red.map((item) => `RED: ${item}`), 'nothing was run.'], data: { ...base, red: facts.red, executed: false } };
  // The check reuses the warm cache by default, trusted only while the cache verify is green (or none has run yet); a red or unreadable verify, or --fresh, runs fresh.
  const { fresh, freshFamilies, line: cacheLine, cache } = cachePlan(ctx, config.defaultBranch, facts.head, options);
  plan.push(cacheLine);
  if (options.full === true) plan.push(FULL_NOTE);
  const data = { ...base, cache };
  if (options.execute !== true) return { ok: true, lines: [...plan, '', 'dry run: no gate was run, nothing written. preconditions OK.'], data: { ...data, red: [], executed: false } };
  const results = await runAll(ctx, config, { dir, common, head: facts.head, platform: options.platform ?? process.platform, credentialNames, fresh, freshFamilies });
  const report = results.map(reportLine);
  const failed = results.filter((result) => !result.pass);
  if (failed.length > 0 && urgent) {
    const { said, ticket } = backfillRed(ctx, { common, urgent, failed, openTicket: options.openTicket });
    return { ok: false, lines: [...plan, ...report, `gate(s) red: ${failed.map((item) => item.name).join(', ')}. No L4 record.`, said], data: { ...data, executed: true, results, promoted: false, ticket } };
  }
  if (failed.length > 0) return { ok: false, lines: [...plan, ...report, `gate(s) red: ${failed.map((item) => item.name).join(', ')}. No L4 record, no tag.`], data: { ...data, executed: true, results } };
  assertUnmoved(ctx, facts.head);
  writeRecord(ctx, { head: facts.head, tag: facts.chosen.tag, results, recordPath, requireCi: config.requireCi, gatesOff: off.entries, cache, promotedFrom: urgent ? { record: `${facts.head}.urgent.json`, reason: urgent.reason, role: urgent.role, at: urgent.createdAt } : null });
  if (urgent) {
    writeUrgent(common, { ...urgent, backfill: { state: 'promoted', at: new Date(ctx.now()).toISOString(), l4: recordPath } });
    return { ok: true, lines: [...plan, ...report, `L4 record written: ${recordPath}`, `back-fill green: urgent release ${urgent.tag} is promoted to a normal L4 release (no re-release, no push)`], data: { ...data, executed: true, results, promoted: true } };
  }
  const created = facts.chosen.state !== 'on-head';
  if (created) git(ctx, ['tag', '-a', facts.chosen.tag, '-m', `release ${facts.chosen.tag}: required gates passed on ${facts.head.slice(0, 12)} (L4 record ${path.basename(recordPath)})`, facts.head]);
  const tagged = created ? `annotated tag ${facts.chosen.tag} created on ${facts.head.slice(0, 10)}` : `annotated tag ${facts.chosen.tag} already on ${facts.head.slice(0, 10)}`;
  return { ok: true, lines: [...plan, ...report, `L4 record written: ${recordPath}`, tagged], data: { ...data, executed: true, results, tagCreated: created } };
}
