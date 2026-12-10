// database-landed.mts - a migration already on the base branch (byte-identical at the merge-base) is landed: R213 keeps it immutable, so
// its destructive-DDL (R259) and dynamic-DDL findings can no longer be acted on in that file. They are reported as known items, never as
// blockers, while the file stays unchanged; a changed landed file is DB_MIGRATION_SHAPE (R213), and a new file is judged in full. An entry
// of hfs.json db.destructiveRulings (database-migrations.mts) re-proves the objects a landed or new migration destroys. The declared baseline
// of a chain reset (hfs.json db.baselineReset, database-reset.mts) reproduces the landed chain source by source: a finding on the lines of a
// source equal to its file at the merge-base is that landed file's known item, and every other line of the baseline is judged in full.
import { mergeBase } from '../../api/git/merge-base.mjs';
import { sameText } from '../../lib/same-text.mjs';
import { readJson, readText } from './read.mjs';
import { defaultGit } from './database-migrations.mjs';
import { baselineResetOf, baselineSegments, declaredBaselineText, segmentMigration } from './database-reset.mjs';
import type { BaselineSegment } from './database-reset.mjs';
import { DB_DYNAMIC_DDL, DB_FOREIGN_KEY_INDEX, DB_FOREIGN_KEY_NAME, DB_MIGRATION_DESTRUCTIVE, DB_PRIMARY_KEY_SHAPE, isActiveMigration } from './database-constants.mjs';
import type { Parsed } from './rule-types.mjs';

/** What the downgrade reads of a finding: its code, level, file, line and message. */
type LandableFinding = { code: string; level: string; path?: string | undefined; line?: unknown; message?: unknown };

/**
 * The codes a landed migration reports as known items: the ones only a rewrite of the immutable file could clear, and the key shape of
 * R431, whose tables and foreign keys on the base are the backlog a new migration does not inherit (a later migration may still clear one).
 */
export const LANDED_KNOWN_CODES: ReadonlySet<string> = new Set([DB_MIGRATION_DESTRUCTIVE, DB_DYNAMIC_DDL, DB_PRIMARY_KEY_SHAPE, DB_FOREIGN_KEY_NAME, DB_FOREIGN_KEY_INDEX]);

/** The merge-base the database rules compare with: of HEAD and `base` when named, else origin/main, else main; null when none resolves. */
export function landedBase(repoRoot: string, base?: string): { ref: string; sha: string } | null {
  for (const ref of base ? [base] : ['origin/main', 'main']) {
    const sha = mergeBase(repoRoot, 'HEAD', ref);
    if (sha) return { ref, sha };
  }
  return null;
}

/** The text of `file` at `sha`, or null; `./` reads the path from the app root, which is a folder of a larger repository when the app is nested in one. */
const committedText = (git: Parsed, repoRoot: string, sha: string, file: string): string | null => {
  const committed = git(['show', `${sha}:./${file}`], { cwd: repoRoot });
  return committed.ok === true ? String(committed.stdout) : null;
};

/** The sources of the declared reset baseline whose text equals their migration at `sha`: the lines of the baseline that are landed. */
function landedSources(repoRoot: string, file: string, sha: string, git: Parsed): BaselineSegment[] {
  const text = declaredBaselineText(baselineResetOf(readJson(repoRoot, 'hfs.json')?.db), file, readText(repoRoot, file));
  if (text === null) return [];
  return baselineSegments(text).filter((segment) => {
    const migration = segmentMigration(segment, file.slice(0, file.lastIndexOf('/')));
    return migration !== null && sameText(segment.text, committedText(git, repoRoot, sha, migration));
  });
}

/**
 * The findings with each error of LANDED_KNOWN_CODES on a migration that is byte-identical at the merge-base turned into a known item
 * (level info, `landed` naming the base), and likewise on a line of the declared reset baseline that lies in a source equal to its landed
 * file. With no merge-base every finding stays as it is.
 */
export function withLandedMigrationsKnown<T extends LandableFinding>(findings: readonly T[], { repoRoot, base, git = defaultGit }: { repoRoot: string; base?: string | undefined; git?: Parsed }): T[] {
  const landable = (finding: T): finding is T & { path: string } => finding.level === 'error' && LANDED_KNOWN_CODES.has(finding.code) && typeof finding.path === 'string' && isActiveMigration(finding.path);
  const files = [...new Set(findings.filter(landable).map((finding) => finding.path))];
  if (!files.length) return [...findings];
  const at = landedBase(repoRoot, base);
  if (at === null) return [...findings];
  const landed = new Set(files.filter((file) => sameText(readText(repoRoot, file), committedText(git, repoRoot, at.sha, file))));
  const sources = new Map(files.filter((file) => !landed.has(file)).map((file) => [file, landedSources(repoRoot, file, at.sha, git)] as const));
  const sourceOf = (finding: T & { path: string }) => (typeof finding.line === 'number' ? sources.get(finding.path)?.find((segment) => segment.first <= (finding.line as number) && (finding.line as number) <= segment.last) : undefined);
  return findings.map((finding) => {
    if (!landable(finding)) return finding;
    if (landed.has(finding.path)) return { ...finding, level: 'info', landed: at.ref, message: `${String(finding.message ?? '')} (known: ${finding.path} is on ${at.ref} unchanged and immutable (R213), so it is reported, not blocking; hfs.json db.destructiveRulings re-proves its objects)` };
    const source = sourceOf(finding);
    return source === undefined ? finding
      : { ...finding, level: 'info', landed: at.ref, message: `${String(finding.message ?? '')} (known: line ${String(finding.line)} of the reset baseline ${finding.path} is its source ${String(source.source)}, unchanged from that migration on ${at.ref} and immutable (R213), so it is reported, not blocking)` };
  });
}
