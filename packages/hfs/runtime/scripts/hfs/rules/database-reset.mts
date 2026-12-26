// A declared one-time baseline reset (hfs.json db.baselineReset) replaces the whole migration history of an app that keeps
// no data worth migrating (a clean database) with ONE new active baseline file. While the baseline is not yet on the base branch the reset
// is pending: the immutability checks (R213 removed/ordering, R257 archive immutability) accept the removal of every older active and
// archived file, because the declared baseline is the new base chain. Once the baseline is on the base branch the declaration is spent and
// every old rule applies to it like to any landed migration. Without the declaration nothing here runs and the old behaviour stays.
// The key takes one entry, or a list with at most one entry for each database folder: each database is one chain with its own baseline.
// The baseline is the concatenation of the chain it replaces, each source after a `-- starci:baseline-source <ts14>_<name>.sql` line, so the
// rules judge it as that chain: while the reset is pending every active migration of the base must be one source, unchanged and in stamp
// order (resetSourceFindings); a source equal to its landed file keeps the landed treatment of database-landed.mts; and the destructive
// rules judge each source as the migration it names (migrationUnits), so a contract source stays a contract migration.
import { isPlainObject } from '../../../engine/plain-object.mjs';
import { sameText } from '../../lib/same-text.mjs';
import { found, readJson } from './read.mjs';
import { DB_BASELINE_SHAPE, DB_MIGRATION_SHAPE, MIGRATIONS_DIR } from './database-constants.mjs';
import type { Parsed } from './rule-types.mjs';

/** The declaration: the one active baseline file, the id the app records for the reset, its date and why. */
export interface BaselineReset {
  baseline: string;
  ruling: string;
  date: string;
  reason: string;
}

const BASELINE_FILE = /^db\/migrations\/(?:(?!archive\/)[a-z0-9][a-z0-9-]*\/)?(\d{14})_[a-z0-9][a-z0-9_-]*\.sql$/;
/** The folder of a migration path: `db/migrations/<database>` (a reset replaces the chain of its baseline's folder only: each database is one chain). */
const folderOf = (file: string) => file.slice(0, file.lastIndexOf('/'));
const RULING = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

const entryOk = (value: unknown): boolean => {
  if (!isPlainObject(value)) return false;
  const entry = value as Record<string, unknown>;
  return Object.keys(entry).sort().join() === 'baseline,date,reason,ruling'
    && typeof entry.baseline === 'string' && BASELINE_FILE.test(entry.baseline)
    && typeof entry.ruling === 'string' && RULING.test(entry.ruling)
    && typeof entry.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(entry.date)
    && typeof entry.reason === 'string' && entry.reason.trim() !== '';
};

/**
 * True for an absent declaration, one well-formed entry {baseline: db/migrations/<database>/<ts14>_<name>.sql, the reset's id, date: YYYY-MM-DD,
 * reason}, or a non-empty list of them in which no two name the same database folder.
 */
export const baselineResetOk = (value: unknown): boolean => {
  if (value === undefined) return true;
  if (!Array.isArray(value)) return entryOk(value);
  return value.length > 0 && value.every(entryOk) && new Set((value as BaselineReset[]).map((entry) => folderOf(entry.baseline))).size === value.length;
};

/** The declared resets of an hfs.json `db` block, none when absent or malformed (the declaration shape reports a malformed one). */
export const baselineResetsOf = (db: Parsed): BaselineReset[] => (baselineResetOk(db?.baselineReset) && db?.baselineReset !== undefined ? [db.baselineReset].flat() as BaselineReset[] : []);

/** The reset ids named by `-- starci:baseline-reset <id>` lines of a file's header comments. */
export function resetMarkers(text: string): string[] {
  const header: string[] = [];
  for (const line of String(text ?? '').replace(/^\uFEFF/, '').split(/\r?\n/)) {
    if (line.trim() && !/^\s*--/.test(line)) break;
    header.push(line);
  }
  return header.flatMap((line) => {
    const marker = /^\s*--\s*starci:baseline-reset\s+(\S+)\s*$/.exec(line);
    return marker ? [marker[1]!] : [];
  });
}

/** Whether the reset is pending: the declared baseline is not yet on the base branch, so the older chain may go. */
export const resetPending = (reset: BaselineReset, baseFiles: readonly string[]): boolean => !baseFiles.includes(reset.baseline);

/**
 * Whether the pending resets retire `file`: some reset is pending and the file does not belong to a database whose declared reset is already
 * on the base branch (that chain is landed again and keeps every rule).
 */
export const resetRetires = (resets: readonly BaselineReset[], baseFiles: readonly string[], file: string): boolean =>
  resets.some((reset) => resetPending(reset, baseFiles)) && !resets.some((reset) => !resetPending(reset, baseFiles) && file.startsWith(`${folderOf(reset.baseline)}/`));

/**
 * The findings of a declared reset over the active migrations: the baseline exists and carries the reset's marker, no other file claims to
 * be a baseline reset, and while the reset is pending no older active file stays and every other new migration sorts after the baseline.
 */
export function baselineResetFindings({ migrations, read, reset, baseFiles, declared = [reset] }: { migrations: string[]; read: (file: string) => string | null; reset: BaselineReset; baseFiles: readonly string[]; declared?: readonly BaselineReset[] }) {
  const findings = [];
  if (!migrations.includes(reset.baseline)) {
    findings.push(found(DB_BASELINE_SHAPE, reset.baseline, `hfs.json db.baselineReset names ${reset.baseline}, which is not an active migration here; the reset needs its one baseline file`));
    return findings;
  }
  if (!resetMarkers(read(reset.baseline) ?? '').includes(reset.ruling)) {
    findings.push(found(DB_BASELINE_SHAPE, reset.baseline, `the baseline must carry a header line "-- starci:baseline-reset ${reset.ruling}" naming the id hfs.json db.baselineReset declares`));
  }
  // A marker no entry declares is judged over all the migrations, so once: with the first declared reset.
  const strays = reset === declared[0] ? migrations.filter((entry) => !declared.some((other) => other.baseline === entry)) : [];
  for (const file of strays) {
    if (resetMarkers(read(file) ?? '').length > 0) findings.push(found(DB_BASELINE_SHAPE, file, `${file} claims to be a baseline reset, but it is no declared baseline (hfs.json db.baselineReset); each database is reset by exactly one baseline file`));
  }
  if (!resetPending(reset, baseFiles)) return findings;
  const stamp = BASELINE_FILE.exec(reset.baseline)?.[1] ?? '';
  const onBase = new Set(baseFiles);
  for (const file of migrations.filter((entry) => entry !== reset.baseline && folderOf(entry) === folderOf(reset.baseline))) {
    if (onBase.has(file)) findings.push(found(DB_MIGRATION_SHAPE, file, `${file} is on the base branch but stays beside the declared baseline ${reset.baseline}; the reset replaces the whole older chain, so delete it`));
    else if ((/^db\/migrations\/(?:[^/]+\/)?(\d{14})_/.exec(file)?.[1] ?? '') <= stamp) findings.push(found(DB_MIGRATION_SHAPE, file, `${file} is stamped at or before the declared baseline ${reset.baseline}; a migration after a reset sorts after the baseline`));
  }
  return findings;
}

/** A source line of a reset baseline: `-- starci:baseline-source <ts14>_<name>.sql`, the migration the text after it reproduces. */
const SOURCE_MARKER = /^\s*--\s*starci:baseline-source\s+(\S+)\s*$/;
const SOURCE_NAME = /^(\d{14})_[a-z0-9][a-z0-9_-]*\.sql$/;
/** A migration of the chain a reset replaces: a file directly in the baseline's database folder (the archive is retired, not a source). */
const chainFile = (reset: BaselineReset, file: string) => file.endsWith('.sql') && folderOf(file) === folderOf(reset.baseline);

/** One stretch of a reset baseline: the migration name it reproduces (null before the first source line), its source line, first and last line (1-based) and text. */
export interface BaselineSegment { source: string | null; marker: number; first: number; last: number; text: string }

/** The baseline cut at its source lines: the text before the first one (source null), then one segment per source line, each up to the next. */
export function baselineSegments(text: string): BaselineSegment[] {
  const lines = String(text ?? '').replace(/^\uFEFF/, '').split(/\r?\n/);
  const segments: BaselineSegment[] = [];
  let open = { source: null as string | null, marker: 0, first: 1, body: [] as string[] };
  const close = (end: number) => segments.push({ source: open.source, marker: open.marker, first: open.first, last: end, text: open.body.join('\n') });
  lines.forEach((line, index) => {
    const marker = SOURCE_MARKER.exec(line);
    if (!marker) { open.body.push(line); return; }
    close(index);
    open = { source: marker[1]!, marker: index + 1, first: index + 2, body: [] };
  });
  close(lines.length);
  return segments;
}

/** The migration path a segment stands for: `<folder>/<source>` (the baseline's database folder) for a well-formed source line, else null. */
export const segmentMigration = (segment: BaselineSegment, folder: string = MIGRATIONS_DIR): string | null => (segment.source !== null && SOURCE_NAME.test(segment.source) ? `${folder}/${segment.source}` : null);

/** The text of a file when it is a declared baseline carrying its ruling marker, else null. */
export const declaredBaselineText = (resets: readonly BaselineReset[], file: string, text: string | null): string | null =>
  (text !== null && resets.some((reset) => file === reset.baseline && resetMarkers(text).includes(reset.ruling)) ? text : null);

/**
 * The findings of a pending reset over its sources: each source line names a `<ts14>_<name>.sql` stamped before the baseline, the sources
 * sort strictly by stamp, and every active migration of the base (`chain`: its file and its text there) is exactly one source whose text
 * equals it. That is the proof the baseline adds nothing to the landed chain but the sources the branch brought (judged in full as new).
 */
export function resetSourceFindings({ reset, text, chain }: { reset: BaselineReset; text: string; chain: ReadonlyMap<string, string | null> }) {
  const findings = [];
  const stamp = BASELINE_FILE.exec(reset.baseline)?.[1] ?? '';
  const seen = new Set<string>();
  let previous = '';
  for (const segment of baselineSegments(text).filter((entry) => entry.source !== null)) {
    const at = { line: segment.marker };
    const migration = segmentMigration(segment, folderOf(reset.baseline));
    if (migration === null || (SOURCE_NAME.exec(segment.source!)?.[1] ?? '') >= stamp) {
      findings.push(found(DB_BASELINE_SHAPE, reset.baseline, `${reset.baseline}:${segment.marker} names the source ${segment.source}; a source line names a migration <ts14>_<name>.sql stamped before the baseline`, at));
      continue;
    }
    if (segment.source! <= previous) findings.push(found(DB_BASELINE_SHAPE, reset.baseline, `${reset.baseline}:${segment.marker} names ${segment.source} after ${previous}; the sources follow in stamp order, each once`, at));
    previous = segment.source! > previous ? segment.source! : previous;
    seen.add(migration);
    if (chain.has(migration) && !sameText(segment.text, chain.get(migration) ?? null)) {
      findings.push(found(DB_BASELINE_SHAPE, reset.baseline, `${reset.baseline}:${segment.marker} reproduces ${migration}, but its text differs from that file on the base branch; a source is the landed file's text whole and unchanged`, at));
    }
  }
  for (const file of chain.keys()) {
    if (!seen.has(file)) findings.push(found(DB_BASELINE_SHAPE, reset.baseline, `${file} is an active migration on the base branch but no source of ${reset.baseline}; the reset baseline concatenates the whole chain, each file after a "-- starci:baseline-source ${file.slice(MIGRATIONS_DIR.length + 1)}" line`));
  }
  return findings;
}

/** The active chain of the base a pending reset must reproduce, from the base's file list. */
export const resetChainFiles = (reset: BaselineReset, baseFiles: readonly string[]): string[] => baseFiles.filter((file) => chainFile(reset, file));

/** One migration as the destructive rules judge it: `file` the path its findings name, `name` the migration it stands for, its text and the line offset of that text in `file`. */
export interface MigrationUnit { file: string; name: string; text: string; offset: number }

/**
 * The migrations as the destructive rules judge them: each file is one unit, except the declared baseline carrying its ruling, which is one
 * unit per source (named by the migration it reproduces, so a contract source stays a contract migration) plus the text before the first.
 */
export function migrationUnits(repoRoot: string, migrations: readonly string[], read: (file: string) => string | null): MigrationUnit[] {
  const resets = baselineResetsOf(readJson(repoRoot, 'hfs.json')?.db);
  return migrations.flatMap((file) => {
    const text = read(file);
    if (text === null) return [];
    const baseline = declaredBaselineText(resets, file, text);
    if (baseline === null) return [{ file, name: file, text, offset: 0 }];
    return baselineSegments(baseline).map((segment) => ({ file, name: segmentMigration(segment, folderOf(file)) ?? file, text: segment.text, offset: segment.first - 1 }));
  });
}
