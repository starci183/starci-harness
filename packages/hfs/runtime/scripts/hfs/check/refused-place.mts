// refused-place.mts - one line for one fact: a path whose place is refused gets no further line. Every rule reports what it sees; this is
// the one place that drops what another line already said of the same path, after all rules ran, so no rule keeps a list of the others.
//   1. A rule that says WHY a path is refused and where it goes silences the general "no slot owns it" line (and what it names beside).
//   2. The line that then refuses the place of a file (or of a folder: its path ends in `/`) silences everything else below that path.
// A line about a secret is never dropped, and a path that lost lines keeps the line that refuses it, so nothing passes that failed before.

import { SECRET_CODES } from '../../lib/secret-codes.mjs';

/** A finding as far as this file reads it. */
interface Placed {
  readonly code: string;
  readonly path?: string | undefined;
  readonly slot?: unknown;
  /** Of BE_KIND_DECLARATION: the kind hfs.json does not declare. */
  readonly kind?: unknown;
}

const GENERAL = ['HFS_SLOT_UNDECLARED', 'HFS_FORBIDDEN_PRESENT'];

/** The rules that say why a path is refused, and what else each silences on that path. */
const NAMED: Readonly<Record<string, readonly string[]>> = {
  HFS_PLAINTEXT_SECRET: [...GENERAL, 'ENV_EXAMPLE_DRIFT'],
  HFS_SECRET_CUSTODY: GENERAL,
  HFS_REPO_LOCAL_CHECK: GENERAL,
  HFS_LINT_SUPPRESSION_FILE: GENERAL,
  HFS_HOST_CRON: GENERAL,
  HFS_DOCS_SITE_UNDECLARED: [...GENERAL, 'HFS_SERVICE_PLACEMENT'],
  HFS_FORBIDDEN_PRESENT: ['HFS_SERVICE_PLACEMENT'],
  HFS_PACKAGE_MANAGER_MIXED: GENERAL,
  HFS_SERVICE_PLACEMENT: ['HFS_SLOT_UNDECLARED'],
  HFS_STACKS_IN_SIDE: GENERAL,
  HFS_ROOT_SRC_FORBIDDEN_FE: GENERAL,
  BE_KIND_UNKNOWN: GENERAL,
  BE_KIND_TRANSPORT: [...GENERAL, 'BE_FEATURE_SHAPE'],
  BE_ENTRYPOINT_ONLY_IN_APPS: GENERAL,
  BE_SCHEMA_OWNER: [...GENERAL, 'BE_FEATURE_SHAPE', 'BE_SOURCE_FORM'],
  BE_SPEC_PLACEMENT: ['BE_FEATURE_SHAPE'],
};

/** The codes that refuse the place of a path, the one that speaks first. */
const PLACE = ['HFS_STACKS_IN_SIDE', 'HFS_ROOT_SRC_FORBIDDEN_FE', 'BE_KIND_UNKNOWN', 'BE_KIND_TRANSPORT', 'BE_ENTRYPOINT_ONLY_IN_APPS', 'HFS_FORBIDDEN_PRESENT', 'HFS_TOOL_CONFIG_LOCAL', 'BE_SPEC_PLACEMENT', 'BE_FEATURE_SHAPE', 'HFS_SLOT_UNDECLARED'];

/** Folders these refuse whole even where the path is written without its slash. */
const FOLDER = new Set(['BE_KIND_UNKNOWN', 'BE_KIND_TRANSPORT', 'HFS_STACKS_IN_SIDE', 'HFS_ROOT_SRC_FORBIDDEN_FE']);

/** Never dropped: what guards a secret, customer data or a server is its own fact wherever the file lies. */
const KEPT: ReadonlySet<string> = new Set([...SECRET_CODES, 'HFS_SCRIPT_XTRACE', 'HFS_PACKAGE_SECRET_NOT_SEALED', 'HFS_PACKAGE_SECRET_RECIPIENT', 'DB_VAULT_WRITE', 'HFS_SEED_PII',
  'HFS_HOST_CRON', 'HFS_DB_DEPLOY_UNGUARDED', 'HFS_WORKFLOW_PIN', 'STACK_TOOLING_REIMPLEMENTED']);

const bare = (path: string): string => path.replace(/\/+$/u, '');

/**
 * Whether a finding refuses a place. BE_ENTRYPOINT_ONLY_IN_APPS does so only of a folder (an app hfs.json does not know), and
 * HFS_TOOL_CONFIG_LOCAL only of a file the slot forbids (with `slot`), never of a key inside package.json.
 */
const refuses = ({ code, path, slot }: Placed): boolean => {
  if (!PLACE.includes(code)) return false;
  if (code === 'BE_ENTRYPOINT_ONLY_IN_APPS') return path?.endsWith('/') === true;
  return code !== 'HFS_TOOL_CONFIG_LOCAL' || slot !== undefined;
};

/** The paths a finding lies on: itself, and every folder above it (without the slash). */
const above = (path: string): string[] => {
  const parts = bare(path).split('/');
  return parts.map((_, at) => parts.slice(0, at + 1).join('/'));
};

/** The findings, each fact of a path once: see the head of the file. The order of the findings is kept. */
export function onePerPlace<T extends Placed>(findings: readonly T[]): T[] {
  const spoken = new Map<string, Set<string>>();
  for (const { code, path } of findings) {
    const silences = NAMED[code];
    if (!silences || path === undefined) continue;
    const held = spoken.get(bare(path)) ?? new Set<string>();
    for (const other of silences) held.add(other);
    spoken.set(bare(path), held);
  }
  // a kind hfs.json does not declare is said once, on hfs.json: not again as a slot that is off for each of its files
  const undeclared = findings.filter(({ code, kind }) => code === 'BE_KIND_DECLARATION' && typeof kind === 'string').map(({ kind }) => `features/${String(kind)}/`);
  const named = findings.filter((finding) => KEPT.has(finding.code) || finding.path === undefined
    || (spoken.get(bare(finding.path))?.has(finding.code) !== true
      && !(finding.code === 'HFS_SLOT_NOT_ENABLED' && undeclared.some((folder) => finding.path?.includes(folder)))));

  // the place line of each refused path: the first of PLACE that speaks of it
  const files = new Map<string, T>();
  const folders = new Map<string, T>();
  for (const finding of named.filter(refuses)) {
    const path = finding.path;
    if (path === undefined) continue;
    const table = path.endsWith('/') || FOLDER.has(finding.code) ? folders : files;
    const held = table.get(bare(path));
    if (!held || PLACE.indexOf(finding.code) < PLACE.indexOf(held.code)) table.set(bare(path), finding);
  }
  return named.filter((finding) => {
    if (KEPT.has(finding.code) || finding.path === undefined) return true;
    const own = files.get(bare(finding.path));
    const folder = above(finding.path).map((path) => folders.get(path)).find(Boolean);
    const refusal = folder ?? own;
    // the refusal itself stays, and so does a second line of the same code at another place of the file
    return refusal === undefined || refusal === finding || (folder === undefined && refusal.code === finding.code && finding.code !== 'BE_SPEC_PLACEMENT');
  });
}
