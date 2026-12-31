// database-landed.mts - a migration already on the base branch (byte-identical at the merge-base) is landed: `db-migration-shape` keeps its text immutable while it is in
// the tree, so its dynamic-DDL and key-shape findings can no longer be acted on in that file. They are reported as known items, never as blockers,
// while the file stays unchanged; a changed landed file is DB_MIGRATION_SHAPE (`db-migration-shape`), and a new file is judged in full.
// A migration moved into its database's folder (`db-databases-missing`: db/migrations/*.sql -> db/migrations/<name>/) keeps its landed identity: the file it
// stands for at the merge-base is the same path, else the source git's rename detection pairs it with, else its pre-move path, and it is
// landed only when its text equals that file's there. A new file, or a moved file whose text changed, has no such twin and is judged in full.
import { mergeBase } from '../../../api/git/merge-base.mjs';
import { sameText } from '../../../lib/same-text.mjs';
import { readText } from '../read.mjs';
import { defaultGit } from './database-migrations.mjs';
import { DB_DYNAMIC_DDL, DB_FOREIGN_KEY_INDEX, DB_FOREIGN_KEY_NAME, DB_PRIMARY_KEY_SHAPE, isActiveMigration, MIGRATIONS_DIR } from './database-constants.mjs';
import type { Parsed } from '../rule-types.mjs';

/** What the downgrade reads of a finding: its code, level, file and message. */
type LandableFinding = { code: string; level: string; path?: string | undefined; message?: unknown };

/**
 * The codes a landed migration reports as known items: the dynamic DDL only a rewrite of the immutable file could clear, and the key shape of
 * `db-primary-key-shape`, whose tables and foreign keys on the base are the backlog a new migration does not inherit (a later migration may still clear one).
 */
export const LANDED_KNOWN_CODES: ReadonlySet<string> = new Set([DB_DYNAMIC_DDL, DB_PRIMARY_KEY_SHAPE, DB_FOREIGN_KEY_NAME, DB_FOREIGN_KEY_INDEX]);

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

/**
 * The path a migration had before `db-databases-missing` moved it into its database's folder: `db/migrations/<name>/<rest>` -> `db/migrations/<rest>` (an archive file
 * `db/migrations/<name>/archive/x.sql` -> `db/migrations/archive/x.sql`); null for a path that sits in no database folder.
 */
export const preMovePath = (file: string): string | null => {
  const rest = file.startsWith(`${MIGRATIONS_DIR}/`) ? file.slice(MIGRATIONS_DIR.length + 1) : '';
  return rest.includes('/') ? `${MIGRATIONS_DIR}/${rest.slice(rest.indexOf('/') + 1)}` : null;
};

/**
 * The renames git detects under db/migrations/ between `sha` and the work tree, new path -> old path (both from the app root). Read once per
 * judgement with `-z` so no path is quoted; a read that fails, or prints anything but rename records, yields no pair.
 */
export function migrationRenames(repoRoot: string, sha: string, git: Parsed): Map<string, string> {
  const result = git(['diff', '--relative', '--name-status', '-z', '-M', '--diff-filter=R', sha, '--', `${MIGRATIONS_DIR}/`], { cwd: repoRoot });
  const pairs = new Map<string, string>();
  if (result?.ok !== true) return pairs;
  const fields = String(result.stdout ?? '').split('\0');
  for (let index = 0; index + 2 < fields.length; index += 1) {
    if (!/^R\d{1,3}$/u.test(fields[index] as string)) continue;
    pairs.set(fields[index + 2] as string, fields[index + 1] as string);
    index += 2;
  }
  return pairs;
}

/** Reads the landed twin of each migration: its own path at `sha`, else its git rename source, else its pre-move path, the first that exists there. */
function landedTwins(repoRoot: string, sha: string, git: Parsed): (file: string) => string | null {
  let renames: Map<string, string> | null = null;
  const cache = new Map<string, string | null>();
  const textAt = (file: string): string | null => {
    if (!cache.has(file)) cache.set(file, committedText(git, repoRoot, sha, file));
    return cache.get(file) ?? null;
  };
  return (file) => {
    const own = textAt(file);
    if (own !== null) return own;
    renames ??= migrationRenames(repoRoot, sha, git);
    for (const twin of [renames.get(file), preMovePath(file)]) {
      if (twin === undefined || twin === null) continue;
      const text = textAt(twin);
      if (text !== null) return text;
    }
    return null;
  };
}

/**
 * The findings with each error of LANDED_KNOWN_CODES on a migration that is byte-identical at the merge-base (at its own path, or at the path
 * it was moved from: its git rename source or its pre-move path) turned into a known item (level info, `landed` naming the base). With no merge-base every
 * finding stays as it is.
 */
export function withLandedMigrationsKnown<T extends LandableFinding>(findings: readonly T[], { repoRoot, base, git = defaultGit }: { repoRoot: string; base?: string | undefined; git?: Parsed }): T[] {
  const landable = (finding: T): finding is T & { path: string } => finding.level === 'error' && LANDED_KNOWN_CODES.has(finding.code) && typeof finding.path === 'string' && isActiveMigration(finding.path);
  const files = [...new Set(findings.filter(landable).map((finding) => finding.path))];
  if (!files.length) return [...findings];
  const at = landedBase(repoRoot, base);
  if (at === null) return [...findings];
  const twinText = landedTwins(repoRoot, at.sha, git);
  const landed = new Set(files.filter((file) => sameText(readText(repoRoot, file), twinText(file))));
  return findings.map((finding) => {
    if (!landable(finding) || !landed.has(finding.path)) return finding;
    return { ...finding, level: 'info', landed: at.ref, message: `${String(finding.message ?? '')} (known: ${finding.path} is on ${at.ref} unchanged and immutable (\`db-migration-shape\`), so it is reported, not blocking)` };
  });
}
