// work-boundary.mts - the executable form of the Work boundary (contexts/project/work.md). The product's Work lives in .starcistacks/ beside the stacks:
// the Master Plan, the brand, the concepts and, in an app that writes content, its writing rules. A Work reader opens the paths below and nothing else of that
// folder: never a unit (<env>/<stack>/), its sealed custody, the check cache, the canvas or the writing rules, which an agent reads only when its brief names them.
// Every other path is agent data (reports, checks, captures, draw rounds, logs, ledgers, worktrees) or belongs to another slot.
//
// Paths are relative to the .starcistacks root, '/'-separated.
const RECORD_FILE = /^(index|evidence).yaml$/;
const ANY = /^.+$/;
const REST = '**';

// Each pattern is a list of segment matchers: a string (exact), a RegExp (one segment) or '**' (one or more segments
// of anything). Order follows §5.1.
/** A path pattern: a list of segment matchers (see below). */
type Pattern = readonly (string | RegExp)[];

const PRODUCT_PATTERNS: readonly Pattern[] = Object.freeze([
  ['master-plan.yaml'],
  ['brand', RECORD_FILE], ['brand', 'assets', REST],
  ['concepts', 'index.yaml'], ['concepts', ANY, 'index.yaml'],
  ['shell', RECORD_FILE],
  ['_resources', /^(environments|identities|fixtures|runtimes)$/, ANY, REST],
  ['_resources', 'grammar-captures', REST],
  ['_derived', /^(index\.yaml|frontier\.md|critique\.yaml|critique\.md)$/],
].map((pattern) => Object.freeze(pattern)));
// The concept records of a product (the catalog and one record per concept), the same.
const CONCEPT_PATTERNS: readonly Pattern[] = PRODUCT_PATTERNS.filter((pattern) => pattern[0] === 'concepts');

const segs = (rel: unknown): string[] => String(rel ?? '').replaceAll('\\', '/').split('/').filter((s) => s && s !== '.');
const fits = (matcher: string | RegExp, seg: string): boolean => (typeof matcher === 'string' ? matcher === seg : matcher.test(seg));

// Match parts[i..] against pattern[p..]. `prefix`: parts is a directory, true when some file under it could match.
function walk(pattern: Pattern, p: number, parts: string[], i: number, prefix: boolean): boolean {
  if (i === parts.length) return prefix ? p < pattern.length : p === pattern.length;
  if (p === pattern.length) return false;
  const m = pattern[p] as string | RegExp;
  if (m === REST) return prefix || parts.length > i;
  return fits(m, parts[i] as string) && walk(pattern, p + 1, parts, i + 1, prefix);
}
const matchFile = (pattern: Pattern, parts: string[]): boolean => walk(pattern, 0, parts, 0, false);

/** The app boundary: of .starcistacks/ a Work reader opens master-plan.yaml, brand/** and the concept records only. */
export function isProductPath(rel: unknown, { dir = false }: { dir?: boolean } = {}): boolean {
  const parts = segs(rel);
  if (parts[0] === 'concepts') return dir ? parts.length <= 2 : CONCEPT_PATTERNS.some((p) => matchFile(p, parts));
  return (!dir && parts.length === 1 && parts[0] === 'master-plan.yaml')
    || (parts[0] === 'brand' && (parts.length > 1 || dir));
}

const ROOT_CACHE_DIRS = new Set(['settle-parity', 'settle-tail', 'runtime', 'canon-seams']);
const ROOT_CACHE_FILE = /^(.*\.tmp\.json|tmp-.*\.json|scan-i18n.*\.json|runtime-budget\.json|ledger-anchor\.json|supervisor-precheck\.mjs)$/;

/**
 * The §5.2 category of a KNOWN agent-data path, or null when the path is not one. Known agent data — the
 * categories scripts/work/validate/check-example-work.mjs refuses in a Work tree [HFS_AGENT_DATA_TRACKED]:
 * ledger, logs-db, worktrees, kernel-evidence, kernel-strays, evidence-bundle, layout-capture (shell/assets),
 * draw-round, stray-report, cache. A path that is neither known agent data nor on the §5.1 list
 * (isProductPath) is drift: product records in a retired layout, kept and reported, never removed by a script.
 */
const rootAgentDataCategory = (parts: string[], dir: boolean, top: string): string | null => {
  if (parts.length === 1 && !dir && top.startsWith('runtime.sqlite')) return 'ledger';
  if (parts.length === 1 && !dir && top.startsWith('logs.sqlite')) return 'logs-db';
  if (top === 'worktrees') return 'worktrees';
  if (top === 'kernel-evidence') return 'kernel-evidence';
  if (top === 'kernel-strays' || top === 'kernel-approvals') return 'kernel-strays';
  if (ROOT_CACHE_DIRS.has(top) && (dir || parts.length > 1)) return 'cache';
  if (parts.length === 1 && !dir && ROOT_CACHE_FILE.test(top)) return 'cache';
  return null;
};

const nestedAgentDataCategory = (dirs: string[], name: string | null | undefined): string | null => {
  if (dirs.includes('draw-loop')) return 'draw-round';
  if (dirs.includes('evidence')) return 'evidence-bundle';
  if (dirs[0] === 'shell' && dirs[1] === 'assets') return 'layout-capture';
  if (name && /^report.*\.json$/.test(name)) return 'stray-report';
  if (name?.endsWith('.tmp.json')) return 'cache';
  return null;
};

export function agentDataCategory(rel: unknown, { dir = false }: { dir?: boolean } = {}): string | null {
  const parts = segs(rel);
  if (!parts.length) return null;
  const top = parts[0] as string;
  const dirs = dir ? parts : parts.slice(0, -1);
  const name = dir ? null : parts.at(-1);
  return rootAgentDataCategory(parts, dir, top) ?? nestedAgentDataCategory(dirs, name);
}
