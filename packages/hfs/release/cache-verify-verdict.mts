// cache-verify-verdict.mts - what a red cache verify says about the committed check cache, family by family (contexts/lane/cache/verify.yaml).
// Each shard of the managed cache-verify.yml (one `app check --env prod --fresh --gate <family>` job) writes `--verdict <file>` and uploads it as the artifact
// `verify-verdict-<n>`, red or green. The release check reads, for the newest red run, the shard jobs (`gh run view --json jobs`) and every verdict, and decides:
//   partial   every verdict is clean (its sha is the run's, no forged record, no record the fresh run rewrote) and every red shard is explained by a verdict that
//             says its family's check failed: the release reuses every family but those (and the families that read their records), which run fresh
//   nothing   anything else: a forged or rewritten record (a replay that disagreed), a verdict missing, unreadable or foreign, a shard job this module cannot read,
//             a red shard no verdict explains (a job that died before its check), a red run no shard explains. That is the default branch of every test below.
// A family is the unit: the records of a family are one verdict on its own inputs, and the verify runs each family in one job (the unit specs are not sharded there), so a
// red test job distrusts the test family whole, never a part of it. Pure: the files and the jobs come in as text and rows.
// A historical CI shard can name a stored family the local command cannot run. Keep the lock and run fresh in that case.
import { APP_CHECK_FAMILIES as FAMILIES, type FamilyId } from '../cache/types.mjs';

/** The version of the verdict file; another one is unreadable, so it distrusts every record. */
export const CHECK_VERDICT_SCHEMA = 'hfs/check-verdict';
/** The artifact name prefix of a shard's verdict, and the file inside each artifact. */
export const VERDICT_ARTIFACT_PREFIX = 'verify-verdict-';
export const VERDICT_FILE = 'verify-verdict.json';

/** What one `app check --verdict` run found. `recordsChanged` is whether the run left the committed cache different from its commit (null when git could not say). */
export interface CheckVerdict {
  readonly schema: typeof CHECK_VERDICT_SCHEMA;
  readonly head: string;
  readonly families: readonly FamilyId[];
  readonly side: string | null;
  readonly ok: boolean;
  readonly forged: number;
  readonly recordsChanged: boolean | null;
}

/** The verdict of one finished `app check` run. Pure. */
export const checkVerdictOf = (input: { head: string; families: Iterable<FamilyId>; side: string | undefined; ok: boolean; forged: number; recordsChanged: boolean | null }): CheckVerdict => ({
  schema: CHECK_VERDICT_SCHEMA, head: input.head, families: [...input.families].sort((a, b) => FAMILIES.indexOf(a) - FAMILIES.indexOf(b)), side: input.side ?? null, ok: input.ok, forged: input.forged, recordsChanged: input.recordsChanged,
});

/** The verdict a file holds, or undefined when it is not JSON or not exactly this shape. Pure. */
export function parseCheckVerdict(text: string): CheckVerdict | undefined {
  let value: unknown;
  try { value = JSON.parse(text); } catch { return undefined; }
  if (typeof value !== 'object' || value === null) return undefined;
  const found = value as Record<string, unknown>;
  const families = found['families'];
  const known = (entry: unknown): entry is FamilyId => typeof entry === 'string' && (FAMILIES as readonly string[]).includes(entry);
  if (found['schema'] !== CHECK_VERDICT_SCHEMA || typeof found['head'] !== 'string' || found['head'] === '' || !Array.isArray(families) || families.length === 0 || !families.every(known)) return undefined;
  const forged = found['forged'];
  if (typeof found['ok'] !== 'boolean' || typeof forged !== 'number' || !Number.isInteger(forged) || forged < 0) return undefined;
  const changed = found['recordsChanged'];
  if (changed !== null && typeof changed !== 'boolean') return undefined;
  const side = found['side'];
  if (side !== null && typeof side !== 'string') return undefined;
  return { schema: CHECK_VERDICT_SCHEMA, head: found['head'], families: families as FamilyId[], side, ok: found['ok'], forged, recordsChanged: changed };
}

/**
 * The families whose records read another family's records, so a distrusted family takes its readers with it. Only the quality baselines (the `sonar` family, which
 * `--gate codecov` selects too) read another family's folder: the line coverage of the `test` records. A spec reads every cache module for such a read and fails when
 * one is not named here (release-cache-verify-verdict.spec.mts). Every other family's key is its own inputs alone.
 */
export const FAMILY_READS: Readonly<Partial<Record<FamilyId, readonly FamilyId[]>>> = { sonar: ['test'] };

/** One job of a run as `gh run view --json jobs` lists it. */
export interface VerifyJob { readonly name?: string; readonly status?: string; readonly conclusion?: string }

/** `verify (--gate test)` and `verify (--gate lint --side be)` name their family; any other `verify (...)` shard is unreadable (undefined). */
export function shardFamily(name: string): FamilyId | undefined {
  const args = /^verify \((.*)\)$/u.exec(name)?.[1];
  const family = args === undefined ? undefined : /^--gate (\w+)(?: --side \w+)?$/u.exec(args)?.[1];
  return (FAMILIES as readonly string[]).includes(family ?? '') ? (family as FamilyId) : undefined;
}

/** What a red verify proves: the families to run fresh, or the reason nothing is trusted. */
export type PartialTrust = { readonly families: readonly FamilyId[]; readonly line: string } | { readonly families?: undefined; readonly reason: string };

const none = (reason: string): PartialTrust => ({ reason });

/**
 * The partial trust of a red verify run `headSha`, from its jobs and the verdict files of its shards (`verdicts`, one text per artifact). Pure; every unexpected shape
 * answers "nothing".
 */
export function partialTrust(headSha: string, jobs: readonly VerifyJob[] | null, verdicts: readonly string[] | null): PartialTrust {
  if (jobs === null) return none('its jobs cannot be read');
  if (verdicts === null) return none('its verdicts cannot be read');
  const shards = jobs.filter((job) => (job.name ?? '').startsWith('verify ('));
  if (shards.length === 0) return none('it has no shard job');
  // The verdict job only repeats the shards, and the image proof and pin jobs judge images, never the check cache; any other job that did not pass is a failure this module cannot read.
  const unknown = jobs.find((job) => !(job.name ?? '').startsWith('verify (') && job.name !== 'verdict' && job.name !== 'image-pins' && !(job.name ?? '').startsWith('image-verify') && job.conclusion !== 'success' && job.conclusion !== 'skipped');
  if (unknown !== undefined) return none(`its job "${unknown.name ?? ''}" is not one this release reads and did not pass`);
  const red: FamilyId[] = [];
  for (const job of shards) {
    const family = shardFamily(job.name ?? '');
    if (family === undefined) return none(`its shard "${job.name ?? ''}" is not one this release reads`);
    if (job.status !== 'completed') return none(`its shard "${job.name ?? ''}" did not finish`);
    if (job.conclusion !== 'success') red.push(family);
  }
  if (red.length === 0) return none('no shard of it is red');
  const read = verdicts.map((text) => parseCheckVerdict(text));
  const parsed: CheckVerdict[] = [];
  for (const verdict of read) {
    if (verdict === undefined) return none('a verdict file is unreadable');
    if (verdict.head !== headSha) return none('a verdict is for another sha');
    if (verdict.forged > 0) return none(`a shard found ${String(verdict.forged)} forged or contradicted record(s)`);
    if (verdict.recordsChanged !== false) return none('a shard left the committed records different from the commit (or could not say)');
    if (verdict.families.length !== 1) return none('a verdict names more than one family');
    parsed.push(verdict);
  }
  const failed = new Set(parsed.filter((verdict) => !verdict.ok).flatMap((verdict) => verdict.families));
  for (const family of new Set(red)) if (!failed.has(family)) return none(`its ${family} shard is red and no verdict says its check failed`);
  const failedFamilies = FAMILIES.filter((family) => red.includes(family));
  const distrust = new Set<FamilyId>(failedFamilies);
  for (const [reader, reads] of Object.entries(FAMILY_READS)) if ((reads ?? []).some((family) => distrust.has(family))) distrust.add(reader as FamilyId);
  const families = FAMILIES.filter((family) => distrust.has(family));
  const readers = families.filter((family) => !failedFamilies.includes(family));
  return { families, line: `red only because the ${failedFamilies.join(', ')} check${failedFamilies.length === 1 ? '' : 's'} failed, with no forged or rewritten record${readers.length === 0 ? '' : ` (${readers.join(', ')} read${readers.length === 1 ? 's' : ''} their records)`}` };
}
