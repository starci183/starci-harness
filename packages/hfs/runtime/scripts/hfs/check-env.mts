// check-env.mts - the environment a `starci app check` run judges for (`--env local|prod`, default local). Both environments judge the same code: hfs, format, db, wiring, lint,
// types, tests, coverage, build and audit are identical and blocking. They differ only in the findings about whether the run is fit to commit, push or release, which a developer
// iterating with locally built harness packages cannot satisfy until `starci npm install-local --restore`. Those codes are marked `localOnly: true` in modules/core/failure-codes.yaml,
// the one owner list; a finding of such a code that carries `local: true` (its producer saw a local-registry build as the only cause) is report-only in `local` and blocks in `prod`.
import path from 'node:path';
import { skillRoot } from '../../engine/runtime-root.mjs';
import { readCatalogOnce } from './catalog-once.mjs';
import { HFS_TECH_DEBT } from './rules/tech-debt.mjs';
import { FAILURE_CODES_FILE } from './check.mjs';

/** The environments `--env` accepts. */
export const CHECK_ENVS = Object.freeze(['local', 'prod'] as const);
export type CheckEnv = (typeof CHECK_ENVS)[number];
/** The environment of a run that names none: a developer machine. */
export const DEFAULT_CHECK_ENV: CheckEnv = 'local';

/** The environment `--env` names (the default when none is given), or undefined when it is none of them. */
export const checkEnvOf = (value: string | undefined): CheckEnv | undefined => CHECK_ENVS.find((env) => env === (value ?? DEFAULT_CHECK_ENV));

/** The failure codes the catalog marks `localOnly: true`: the only findings `--env local` can report instead of refuse. */
export function localOnlyCodes(root: string = skillRoot): ReadonlySet<string> {
  const catalog = readCatalogOnce(path.join(root, FAILURE_CODES_FILE)) as Record<string, { localOnly?: unknown } | undefined> | null;
  return new Set(Object.entries(catalog ?? {}).filter(([, entry]) => entry?.localOnly === true).map(([code]) => code));
}

/** A finding as the environment reads it. */
export interface EnvFinding { code?: string | null | undefined; level?: string | undefined; local?: unknown; due?: unknown; debtKind?: unknown; report?: boolean | undefined }

/**
 * The failure codes the catalog marks `tracker: true`: the gallery's
 * to-do list of UX/UI work (a touched screen with no UI audit, a route with no screen.yaml, a built design page with no shots). They never block anything: `--env local`
 * lists them as info, report-only; `--env prod` (the pre-push hook, CI, the release gate) leaves them out. Concept rules are never tracker codes and still block.
 */
export function trackerCodes(root: string = skillRoot): ReadonlySet<string> {
  const catalog = readCatalogOnce(path.join(root, FAILURE_CODES_FILE)) as Record<string, { tracker?: unknown } | undefined> | null;
  return new Set(Object.entries(catalog ?? {}).filter(([, entry]) => entry?.tracker === true).map(([code]) => code));
}

/** The findings with the tracker codes judged for `env`: in `local` each is an info finding, report-only; in `prod` they are left out. Every other finding is unchanged. */
export function trackedForEnv<T extends EnvFinding>(findings: readonly T[], env: CheckEnv, codes: ReadonlySet<string> = trackerCodes()): T[] {
  const isTracker = (finding: T): boolean => typeof finding.code === 'string' && codes.has(finding.code);
  if (env !== 'local') return findings.filter((finding) => !isTracker(finding));
  return findings.map((finding) => (isTracker(finding) ? { ...finding, level: 'info', report: true } : finding));
}

/** Whether the finding is one a local-registry loop alone causes: a localOnly code the producer marked `local`. */
export const isLocalOnly = (finding: EnvFinding, codes: ReadonlySet<string>): boolean => finding.local === true && typeof finding.code === 'string' && codes.has(finding.code);

/** A due code cleanup warns locally. Only the marked local-only findings are report-only. Production keeps every error. */
export function judgedForEnv<T extends EnvFinding>(findings: readonly T[], env: CheckEnv, codes: ReadonlySet<string> = localOnlyCodes()): T[] {
  return findings.map((finding) => {
    if (env !== 'local') return finding;
    if (finding.code === HFS_TECH_DEBT && finding.due === true && finding.debtKind === 'code') return { ...finding, level: 'warning' };
    return isLocalOnly(finding, codes) ? { ...finding, report: true } : finding;
  });
}

/** The error findings `--env local` lists as report-only: the local-only ones. */
export const localReported = <T extends EnvFinding>(findings: readonly T[], codes: ReadonlySet<string> = localOnlyCodes()): T[] => findings.filter((finding) => finding.level === 'error' && isLocalOnly(finding, codes));

/** The verdict line of a green local run that still lists local findings, or null. */
export function localVerdictLine(reported: readonly EnvFinding[]): string | null {
  if (reported.length === 0) return null;
  return `gate: green for local (not pushable), ${String(reported.length)} local finding(s) report-only until \`starci npm install-local --restore\`: ${[...new Set(reported.map((finding) => String(finding.code)))].join(', ')}`;
}
