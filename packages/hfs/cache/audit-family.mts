// audit-family.mts - the `audit` family of `starci app check` (`ci-parity-step-failed`): the production dependency audit of the app's own managed CI, run as CI
// runs it. The command is read from the app's rendered `.github/workflows/ci.yml` (`starci app audit --omit-dev --level=high`, which runs `npm audit --omit=dev --json`
// and judges it against the audit exceptions, or the app's quality declaration), never restated here, so the local run follows the workflow sync renders.
// The audit asks the registry's advisories, which change without the tree: it runs on every run that selects it.
// The builds of the app, its boot proof and the entity drift (`app db drift`, which needs a scratch database) are CI's: a check that touches what the drift step compares says so (driftNotJudged).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseYaml } from '../runtime/engine/yaml.mjs';
import { loadTypescript } from '../runtime/scripts/lib/package-at.mjs';
import { ENTITY_LIST } from '../db/entity-list.mjs';
import type TypeScript from 'typescript';
import type { CheckFinding } from '../runtime/scripts/hfs/check.mjs';
import { childrenInTurn } from '../runtime/scripts/api/node/run-node.mjs';
import type { CommandRun } from './steps.mjs';
import type { CheckSession, FamilyReport } from './types.mjs';

/** The rendered workflow the families read. */
export const CI_WORKFLOW = '.github/workflows/ci.yml';
/** The job and the step of the workflow that audit the production dependencies. */
const AUDIT = { job: 'fast', name: 'production dependency audit' } as const;

/** The audit step of the workflow: its command and the plain environment it sets. */
export interface AuditStep {
  readonly run: string;
  readonly env: Readonly<Record<string, string>>;
}

/** A change this run did not compare with the database: a warning, because CI judges it (`app db drift` needs a database). */
export const DATABASE_SKIPPED = 'CI_PARITY_DB_SKIPPED';

interface WorkflowStep { readonly name?: unknown; readonly run?: unknown; readonly env?: unknown }

/**
 * The audit steps of the workflow text. A step whose command reads a GitHub expression (`${{ ... }}`) is CI's alone; an environment value that reads one is
 * dropped, and so is NODE_OPTIONS (the memory plan sizes the heap locally).
 */
export function auditStepsOf(workflow: string): AuditStep[] {
  let parsed: unknown;
  try { parsed = parseYaml(workflow); } catch { return []; }
  const jobs = (parsed as { jobs?: Record<string, { steps?: readonly WorkflowStep[] }> } | null)?.jobs ?? {};
  const steps: AuditStep[] = [];
  for (const step of jobs[AUDIT.job]?.steps ?? []) {
    if (step.name !== AUDIT.name || typeof step.run !== 'string' || step.run.includes('${{')) continue;
    const env: Record<string, string> = {};
    for (const [key, value] of Object.entries((step.env ?? {}) as Record<string, unknown>)) {
      const text = String(value);
      if (key !== 'NODE_OPTIONS' && !text.includes('${{')) env[key] = text;
    }
    steps.push({ run: step.run.trim(), env });
  }
  return steps;
}

/** The audit steps of the app at `repoRoot`; none when it has no managed workflow. */
export function auditStepsFor(repoRoot: string): AuditStep[] {
  try { return auditStepsOf(fs.readFileSync(path.join(repoRoot, CI_WORKFLOW), 'utf8')); } catch { return []; }
}

/** The shell CI's `run:` lines need (`&&`): cmd on Windows, sh elsewhere. */
export function shellArgv(command: string, platform: NodeJS.Platform = process.platform, env: NodeJS.ProcessEnv = process.env): string[] {
  return platform === 'win32' ? [env['ComSpec'] ?? 'cmd.exe', '/d', '/s', '/c', command] : ['/bin/sh', '-c', command];
}

const tailOf = (text: string): string => text.split('\n').map((line) => line.trim()).filter(Boolean).slice(-5).join(' | ').slice(0, 600);

/** A back-end source that says SQL. */
const SQL_SOURCE = /^be\/src\/.+\.(?:sql|entity)\.[cm]?tsx?$/u;
/** A file the migrations are made of. */
const isDbInput = (file: string): boolean => file.startsWith('db/') || file === 'supabase' || file.startsWith('supabase/') || file.endsWith('.sql');

/** What a tsconfig resolves to with everything it extends; without one the compiler's own defaults. */
function compilerOptions(ts: typeof TypeScript, file: string): TypeScript.CompilerOptions {
  if (!fs.existsSync(file)) return {};
  const { config = {} } = ts.readConfigFile(file, (name) => ts.sys.readFile(name)) as { config?: unknown };
  return ts.parseJsonConfigFileContent(config, { ...ts.sys, readDirectory: () => [] }, path.dirname(file), undefined, file).options;
}

/**
 * The back-end files the entity list reaches through its imports (side-relative resolution, app-relative paths). The imports are resolved with the app's
 * TypeScript, else the one beside this package (resolution reads the tsconfig and the tree, not the compiler's version); every back-end file when no compiler resolves at all.
 */
function entityFiles(session: CheckSession): ReadonlySet<string> {
  const root = session.root;
  if (session.index.hashOf(ENTITY_LIST) === undefined) return new Set();
  const beRoot = path.join(root, 'be');
  const ts = loadTypescript(beRoot, root, path.dirname(fileURLToPath(import.meta.url)));
  if (ts === null) return new Set(session.index.paths.filter((file) => file.startsWith('be/')));
  const options = compilerOptions(ts, path.join(beRoot, 'tsconfig.json'));
  const seen = new Set<string>();
  const queue = [ENTITY_LIST.slice('be/'.length)];
  while (queue.length > 0) {
    const file = queue.pop() as string;
    if (seen.has(file)) continue;
    seen.add(file);
    const absolute = path.join(beRoot, file);
    let text: string;
    try { text = fs.readFileSync(absolute, 'utf8'); } catch { continue; }
    for (const { fileName } of ts.preProcessFile(text, true, true).importedFiles) {
      const resolved = ts.resolveModuleName(fileName, absolute, options, ts.sys).resolvedModule;
      if (resolved === undefined || resolved.isExternalLibraryImport === true) continue;
      const next = path.relative(beRoot, resolved.resolvedFileName).split(path.sep).join('/');
      if (!next.startsWith('../') && !path.isAbsolute(next) && !seen.has(next)) queue.push(next);
    }
  }
  return new Set([...seen].map((file) => `be/${file}`));
}

/**
 * What a check says when the change touches what `app db drift` compares (a file the entity list reaches, a migration, another db input): that
 * nothing here compared them, and the command that does. Null when the app keeps no entity list or the change touches none of it.
 */
export function driftNotJudged(session: CheckSession, changed: readonly string[]): CheckFinding | null {
  if (session.index.hashOf(ENTITY_LIST) === undefined || changed.length === 0) return null;
  const db = changed.filter((file) => isDbInput(file) || SQL_SOURCE.test(file));
  const sources = changed.filter((file) => file.startsWith('be/') && file.endsWith('.ts'));
  const reached = sources.length === 0 ? new Set<string>() : entityFiles(session);
  const touched = [...new Set([...db, ...sources.filter((file) => reached.has(file))])].sort();
  const [first] = touched;
  if (first === undefined) return null;
  const rest = touched.length === 1 ? '' : ` and ${String(touched.length - 1)} more`;
  return { code: DATABASE_SKIPPED, level: 'warning', engine: 'db', path: first, message: `${first}${rest} changed what the entities or the migrations say, and this check did not compare the two: run \`starci app db drift\` before the push; CI runs it, and it is the step that finds BE_ENTITY_SCHEMA_DRIFT` };
}

/** Runs the audit steps and reports the family; a failed step is CI_PARITY_STEP_FAILED with its last lines. */
export async function runAuditFamily(session: CheckSession, { repoRoot, env, run, steps = auditStepsFor(repoRoot) }: {
  repoRoot: string; env: NodeJS.ProcessEnv; run: CommandRun; steps?: readonly AuditStep[];
}): Promise<{ findings: CheckFinding[]; report: FamilyReport }> {
  const findings: CheckFinding[] = [];
  const progress = session.progress.step('audit', 'dependency audit', steps.length);
  const children = childrenInTurn();
  for (const [index, step] of steps.entries()) {
    const result = await children.of(() => run({ kind: 'install', label: `app check audit ${AUDIT.name}`, cwd: repoRoot, argv: shellArgv(step.run, process.platform, env), env: { ...env, ...step.env } }));
    if (result === undefined) continue;
    if (result.status !== 0 || result.error !== undefined) {
      const why = result.error === undefined ? `exit ${String(result.status)}` : result.error.message;
      findings.push({ code: 'CI_PARITY_STEP_FAILED', level: 'error', engine: 'audit', path: CI_WORKFLOW, message: `${CI_WORKFLOW} ${AUDIT.job} / ${AUDIT.name} (${step.run}) failed locally as it would in CI (${why}): ${tailOf(`${result.stdout}\n${result.stderr}`)}` });
    }
    progress.tick(index + 1, 0, index + 1);
  }
  progress.end();
  const reason = steps.length === 0 ? `${CI_WORKFLOW} has no audit step` : `${String(steps.length)} step(s) of ${CI_WORKFLOW}, never cached`;
  const report: FamilyReport = { family: 'audit', mode: 'full', reason, checked: steps.length, reused: 0, newFindings: findings.length, knownFindings: 0, fixedFindings: 0 };
  session.report(report);
  children.end();
  return { findings, report };
}
