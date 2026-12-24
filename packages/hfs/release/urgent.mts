// urgent.mts - `starci app release push --urgent --reason "<text>"`, the sanctioned urgent path (an urgent
// deploy needs no CI). It runs only the fast local checks (typecheck and the build), or
// reuses a green row the gate already recorded for HEAD with the same command and an unchanged log; tags HEAD (annotated) and pushes the default
// branch and the tag in ONE atomic push through the repository's hook (never --no-verify, `git push --dry-run --atomic` first); then writes the
// URGENT record <git common dir>/starci-release/<HEAD>.urgent.json naming who (the caller's role), why (the reason), each check with its verdict and the
// commit. The candidate CI is not waited for. The full gate runs later on the same tag (`app check --release --backfill <tag>`, gate.mts), and the deploy
// safety floor (backup, migrate preview then execute, readiness, rollback) is never skipped (stack/urgent-floor.mts).
import fs from 'node:fs';
import path from 'node:path';
import { firstLine } from '../stack/context.mjs';
import { failure, refusal } from '../stack/errors.mjs';
import { assertUnmoved, git, inspect, offRows, releaseDir, runGate, summaryOf } from './gate.mjs';
import type { Gate, GateRow, ReleaseConfig } from './gate.mjs';
import type { VerbContext, VerbResult } from './index.mjs';
import { assertNames, branchRefs, probe, tagRefs } from './push.mjs';
import { URGENT_RULING, URGENT_SCHEMA, greenRow, parseUrgentTrailers, recordRow, urgentTrailerBlock, writeUrgent } from './records.mjs';

/**
 * The fast local checks of an urgent release, by gate name, in the order they run: what can break production, the types and the build.
 * App check, lint and the tests wait for the back-fill (`check --release --backfill`).
 */
export const URGENT_CHECKS = Object.freeze(['typecheck', 'build', 'build-be', 'build-fe']);
const REASON_MAX = 500;

/** The reason, one line of plain text; an urgent release without one is refused. */
function reasonOf(value: unknown): string {
  const reason = String(value ?? '').replaceAll(/\s+/gu, ' ').trim();
  if (reason === '') throw refusal('RELEASE_URGENT_REASON_MISSING', 'an urgent release says why: --reason "<text>"');
  if (reason.length > REASON_MAX) throw refusal('RELEASE_URGENT_REASON_MISSING', `--reason is one line of at most ${REASON_MAX} characters`);
  return reason;
}

/** The urgent checks this app declares, from its release gates, in URGENT_CHECKS order. */
/** An urgent check: a gate to run (or reuse), with an optional note. */
interface UrgentCheck { name: string; gate: Gate | null; note: string | null }

function urgentGates(config: ReleaseConfig, off: ReadonlyMap<string, string>): UrgentCheck[] {
  // A check whose gate the app declares off (contexts/lane/lint/gates-that-stay.yaml: `types`) is not run; the build checks always are.
  const declared = URGENT_CHECKS.filter((name) => !off.has(name)).map((name) => config.gates.find((gate) => gate.name === name)).filter((gate): gate is Gate => Boolean(gate));
  if (declared.length === 0) throw refusal('RELEASE_URGENT_NO_CHECKS', `the release gates declare none of ${URGENT_CHECKS.join(', ')}: an urgent release still runs its fast local checks`);
  return declared.map((gate) => ({ name: gate.name, gate, note: null }));
}

/** Runs (or reuses) each check in order and stops at the first red one. Returns the rows of the record. */
async function runChecks(ctx: VerbContext, checks: readonly UrgentCheck[], { common, head, dir, platform }: { common: string; head: string; dir: string; platform: string }): Promise<GateRow[]> {
  fs.mkdirSync(dir, { recursive: true });
  const rows: GateRow[] = [];
  for (const check of checks) {
    if (!check.gate) {
      rows.push({ name: check.name, command: null, pass: true, reused: false, detail: check.note as string, log: null, logSha256: null });
      continue;
    }
    const command: string = check.gate.command.join(' ');
    const reused = greenRow(common, head, check.name, command);
    if (reused) {
      rows.push({ ...reused, reused: true, ...(check.note ? { note: check.note } : {}) });
      continue;
    }
    const row = await runGate(ctx, check.gate, { dir, platform, credentialNames: [] });
    recordRow(common, head, row);
    rows.push({ ...row, reused: false, ...(check.note ? { note: check.note } : {}) });
    if (!row.pass) break;
  }
  return rows;
}

const checkLine = (row: GateRow): string => (row.command === null ? `SKIP ${row.name} (${row.detail})` : `${row.reused ? 'REUSED ' : ''}${summaryOf(row)}`);

function planOf(checks: readonly UrgentCheck[]): string[] {
  return ['urgent checks (each must pass; a green row recorded for HEAD with the same command and log is reused):',
    ...checks.map((check) => `  ${check.name.padEnd(10)} ${check.gate ? check.gate.command.join(' ') : '(nothing to run)'}${check.note ? `  [${check.note}]` : ''}`)];
}

/**
 * Writes the urgent trailers (`Starci-Urgent`, `Starci-Urgent-Reason`) into the annotation of the release tag, so the tag's own CI run knows the release was
 * urgent and back-fills its record instead of deploying it again. A new tag carries them from the start; a tag the gate already put on HEAD and nobody has
 * published yet is re-annotated (its message kept, the trailers appended); a tag already on the remote is never moved, so it stays without them and the line says so.
 */
function annotateTag(ctx: VerbContext, { tag, head, role, reason, onHead, unpublished }: { tag: string; head: string; role: string; reason: string; onHead: boolean; unpublished: boolean }): { written: boolean; line: string } {
  const trailers = urgentTrailerBlock(role, reason);
  if (!onHead) {
    git(ctx, ['tag', '-a', tag, '-m', `URGENT release ${tag} on ${head.slice(0, 12)} by ${role}: ${reason} (fast local checks only; back-fill: starci app check --release --backfill ${tag})`, '-m', trailers, head]);
    return { written: true, line: `tag trailers   ${tag}: Starci-Urgent, Starci-Urgent-Reason` };
  }
  const message = git(ctx, ['for-each-ref', '--format=%(contents)', `refs/tags/${tag}`]).stdout;
  if (parseUrgentTrailers(message)) return { written: true, line: `tag trailers   ${tag}: already there` };
  if (!unpublished) return { written: false, line: `tag trailers   NONE: ${tag} is already published without them and a published tag is never moved; the deploy record still names the urgent role and reason` };
  git(ctx, ['tag', '-a', '-f', tag, '-m', message.trim() === '' ? `release ${tag}` : message.trim(), '-m', trailers, head]);
  return { written: true, line: `tag trailers   ${tag}: re-annotated (not yet published): Starci-Urgent, Starci-Urgent-Reason` };
}

/**
 * `starci app release push --urgent`. options: { execute, remote, reason, role, platform }. Dry run prints the checks, the tag and the push it would
 * make; --execute runs them, tags, pushes atomically and writes the urgent record. A red check is RELEASE_URGENT_CHECK_RED: nothing tagged, nothing pushed.
 */
export async function releaseUrgentPush(ctx: VerbContext, config: ReleaseConfig, options: {
  execute?: boolean | undefined; remote?: string | boolean | undefined; reason?: string | boolean | undefined; role?: string | undefined; platform?: string;
} = {}): Promise<VerbResult & { lines: string[] }> {
  const reason = reasonOf(options.reason);
  const role = options.role ?? 'unset';
  const remote = (options.remote ?? 'origin') as string;
  const branch = config.defaultBranch;
  assertNames(remote, branch);
  const facts = inspect(ctx, config, {});
  const { head, chosen } = facts;
  const common = releaseDir(ctx);
  const dir = path.join(common, head.slice(0, 12));
  const checks = urgentGates(config, offRows(ctx.cwd, ctx.env as NodeJS.ProcessEnv).dropped);
  const out = [...facts.out, `urgent         ${URGENT_RULING}`, `reason         ${reason}`, `role           ${role}`, ...planOf(checks)];
  const data: Record<string, unknown> = { head, tag: chosen.tag, remote, branch, urgent: true, reason, role, checks: [], pushed: false };
  if (facts.red.length > 0) return { ok: false, lines: [...out, ...facts.red.map((item) => `RED: ${item}`), 'nothing run, nothing pushed.'], data: { ...data, red: facts.red } };
  const red: string[] = [];
  const refs = [...branchRefs(ctx, { head, remote, branch }, red).refs, ...(chosen.state === 'on-head' ? tagRefs(ctx, { remote, tag: chosen.tag }, red) : [`refs/tags/${chosen.tag}`])];
  out.push(`plan           git tag -a ${chosen.tag}${chosen.state === 'on-head' ? ' (already on HEAD)' : ''}, then git push --atomic ${remote} ${refs.join(' ') || '(nothing)'}; no candidate CI`);
  if (red.length > 0) return { ok: false, lines: [...out, ...red.map((item) => `RED: ${item}`), 'nothing run, nothing pushed.'], data: { ...data, red } };
  if (options.execute !== true) return { ok: true, lines: [...out, 'dry run: no check run, nothing tagged or pushed. ready; re-run with --execute.'], data };
  const rows = await runChecks(ctx, checks, { common, head, dir, platform: options.platform ?? process.platform });
  data.checks = rows;
  out.push(...rows.map(checkLine));
  const failed = rows.find((row) => !row.pass);
  if (failed) throw failure('RELEASE_URGENT_CHECK_RED', `${failed.name} is red (${failed.detail}; log ${failed.log}): nothing tagged, nothing pushed`);
  assertUnmoved(ctx, head);
  const trailers = annotateTag(ctx, { tag: chosen.tag, head, role, reason, onHead: chosen.state === 'on-head', unpublished: refs.includes(`refs/tags/${chosen.tag}`) });
  out.push(trailers.line);
  if (refs.length > 0) {
    const hook = probe(ctx, remote, refs, red);
    out.push(...hook.lines);
    if (red.length > 0) return { ok: false, lines: [...out, ...red.map((item) => `RED: ${item}`), `nothing pushed; ${chosen.tag} stays local.`], data };
    const run = git(ctx, ['push', '--atomic', remote, ...refs], { allowFail: true });
    if (run.code !== 0) return { ok: false, lines: [...out, `push failed: ${firstLine(run.stderr)}; ${chosen.tag} stays local.`], data };
  }
  const record = {
    schema: URGENT_SCHEMA, head, tag: chosen.tag, createdAt: new Date(ctx.now()).toISOString(), producedBy: 'starci app release push --urgent',
    role, reason, trailers: trailers.written, ruling: URGENT_RULING, remote, branch, refs, pushed: true, checks: rows, backfill: null,
  };
  writeUrgent(common, record);
  return { ok: true, lines: [...out, `pushed to ${remote}: ${refs.join(' ') || '(already there)'}`, `URGENT record written: ${path.join(common, `${head}.urgent.json`)}`, `back-fill later: starci app check --release --backfill ${chosen.tag} --execute (in a clean checkout of ${chosen.tag})`], data: { ...data, pushed: true, record: path.join(common, `${head}.urgent.json`) } };
}
