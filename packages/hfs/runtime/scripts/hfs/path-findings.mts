// hfs-path-findings.mjs - the per-path judgements of the slot manifest: what a tracked path is. One function, two surfaces: `starci app check`
// (checkRepo) runs it over the tracked tree and keeps the findings that have no TypeScript file to sit on; the lint canon's project graph
// (scripts/hfs/project-graph.mjs) runs it over the same tree and serves the findings on a TypeScript file as ESLint reports.
//   HFS_SLOT_UNDECLARED / HFS_SLOT_AMBIGUOUS / HFS_SLOT_NOT_ENABLED / HFS_FORBIDDEN_PRESENT / HFS_TOOL_CONFIG_LOCAL / HFS_TRACKED_MUST_BE_IGNORED (R01, R16)
//   BE_SOURCE_FORM (R89, the file name), BE_SPEC_PLACEMENT (R102)
import fs from 'node:fs';
import path from 'node:path';
import { allowsFile } from './allows.mjs';
import { isFeTestPath } from './rules/fe-no-tests.mjs';
import { slotOwnsSecrets } from './rules/secrets.mjs';
import { specPlacementFindings } from './rules/spec-placement.mjs';
import { APP_SCOPE } from './slots.mjs';
import type { Resolver } from './slots.mjs';
import type { PlacedPath } from './slot-classify.mjs';
import type { RuleParams, Slot } from './manifest-shape.mjs';

/** A finding of the slot manifest over one path; the keys beyond the four every finding carries depend on its code. */
export interface PathFinding {
  code: string;
  level: string;
  path: string;
  message: string;
  origin?: string;
  [detail: string]: unknown;
}

/** What sourceFormFinding needs of a file the source-form rule applies to. */
interface SourceFormContext {
  c: PlacedPath;
  base: string;
  suffixes: string[];
  bannedSuffixes: string[];
}

const KEBAB = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SOURCE_ROOT = /^(?:src|apps)\//;
const FREE_NAMES = new Set(['index.ts', 'main.ts']);
const PLAIN_ENTRY = /^<[a-z][a-z0-9-]*>.ts$/;
/**
 * Where the work of a banned data-access suffix goes. The suffix is banned by the manifest (ruleParams.be.bannedSuffixes);
 * this only adds the convention's home to the finding, so a file that is a repository or a store is told what replaces it.
 */
const DATA_ACCESS_HOME = 'SQL text is a constant in <name>.sql.ts of the capability persistence/ folder, and data access is the capability *.service.ts (or the application *.handler.ts) calling the shared EntityManager through its Inject<Conn>EntityManager()';
const BANNED_SUFFIX_HOME: Readonly<Record<string, string>> = Object.freeze({ repository: DATA_ACCESS_HOME, store: DATA_ACCESS_HOME });

function sourceFormContext(file: string, resolver: Resolver, suffixes: string[], bannedSuffixes: string[]): SourceFormContext | null {
  if (!file.endsWith('.ts') || !SOURCE_ROOT.test(file)) return null;
  const c = resolver.classifyPath(file);
  if (c.status !== 'owned' || c.tracking === 'ignored') return null;
  const base = path.posix.basename(file);
  if (FREE_NAMES.has(base)) return null;
  const slot = resolver.slot(c.slot);
  if (slot?.lintProfile === 'nivoos') return null;
  // A file slot declares its one file by its path (be.platform.database.entities: src/modules/platform/database/entities.ts).
  if (slot?.path === c.path) return null;
  if ([...(slot?.requires ?? []), ...(slot?.allows ?? [])].includes(base)) return null;
  const admitted = allowsFile(resolver, file);
  // Environment parsing is an app slot role, not a source suffix admitted outside that matching app file.
  if (c.slot.startsWith('be.app.') && admitted?.allowed && admitted.entry === '<app>.env.ts') return null;
  if (admitted?.allowed && admitted.entry?.includes('/') && path.posix.basename(admitted.entry) === base) return null;
  // A plain entry names its file by a variable only (`<x>.ts`, or `compose/<area>.ts` of an app slot): a kebab name is its form.
  if (admitted?.allowed && PLAIN_ENTRY.test(path.posix.basename(admitted.entry ?? '')) && KEBAB.test(base.slice(0, -'.ts'.length))) return null;
  if (c.slot === 'be.persistence' && path.posix.basename(path.posix.dirname(file)) === 'migrations') return null;
  return { c, base, suffixes, bannedSuffixes };
}

function sourceFormFinding(file: string, { c, base, suffixes, bannedSuffixes }: SourceFormContext, boundSuffixes: Map<string, Slot>): PathFinding | null {
  const parts = base.slice(0, -'.ts'.length).split('.');
  const banned = parts.slice(1).find((part) => bannedSuffixes.includes(part));
  if (banned) {
    const homeNote = BANNED_SUFFIX_HOME[banned] ? `. ${BANNED_SUFFIX_HOME[banned]}` : '';
    return { code: 'BE_SOURCE_FORM', level: 'error', path: file, suffix: banned, message: `${file}: the suffix .${banned} is banned; use a role from the closed suffix list (${suffixes.join(', ')})${homeNote}` };
  }
  if (boundSuffixes.has(parts.at(-1) as string) && parts.length >= 2 && (boundSuffixes.get(parts.at(-1) as string) as Slot).id !== c.slot) {
    return { code: 'BE_SOURCE_FORM', level: 'error', path: file, suffix: parts.at(-1), message: `${file}: the suffix .${parts.at(-1)}.ts belongs to ${(boundSuffixes.get(parts.at(-1) as string) as Slot).path} only; move the file there` };
  }
  if (parts.length < 2 || !parts.every((part) => KEBAB.test(part)) || !suffixes.includes(parts.at(-1) as string)) {
    return { code: 'BE_SOURCE_FORM', level: 'error', path: file, message: `${file}: the name must be <kebab-name>.<suffix>.ts with a suffix from the closed list (${suffixes.join(', ')}), or index.ts, main.ts or a migration` };
  }
  return null;
}

/**
 * BE_SOURCE_FORM (R89): every tracked src/ or apps/ TypeScript file of a back end is index.ts, main.ts, the one file a file
 * slot names by its path (the entity registry src/modules/platform/database/entities.ts), a migration of be.persistence, the matching <app>.env.ts explicitly admitted by its app slot, or <kebab-name>.<suffix>.ts with <suffix> in the closed vocabulary ruleParams.be.suffixes (a name such
 * as order.service.spec.ts keeps its inner words kebab-case). A suffix of ruleParams.be.bannedSuffixes anywhere in the
 * name is refused by name. Paths no slot owns are HFS_SLOT_UNDECLARED's, not this code's.
 */
function sourceFormFindings({ files, resolver }: { files: string[]; resolver: Resolver }): PathFinding[] {
  const { suffixes, bannedSuffixes } = resolver.ruleParams() as RuleParams as { suffixes: string[]; bannedSuffixes: string[] };
  // A suffix a slot names in its own file pattern (`*.builder.ts` of be.tests.fixtures.builders) is that slot's role: a file with it
  // anywhere else is refused, so a builder cannot live beside a service or in the fixtures root.
  const boundSuffixes = new Map<string, Slot>();
  for (const slot of resolver.slots()) {
    const bound = /\*\.([a-z0-9-]+)\.ts$/.exec(slot.path ?? '')?.[1];
    if (bound && suffixes.includes(bound)) boundSuffixes.set(bound, slot);
  }
  const findings: PathFinding[] = [];
  for (const file of files) {
    const context = sourceFormContext(file, resolver, suffixes, bannedSuffixes);
    if (!context) continue;
    const finding = sourceFormFinding(file, context, boundSuffixes);
    if (finding) findings.push(finding);
  }
  return findings;
}

function forbiddenPathFinding(file: string, c: PlacedPath, resolver: Resolver): PathFinding | null {
  const slot = resolver.slot(c.slot) as Slot;
  if (slotOwnsSecrets(slot)) return null;
  const own = slot.rules?.includes('HFS_TOOL_CONFIG_LOCAL') ? 'HFS_TOOL_CONFIG_LOCAL' : 'HFS_FORBIDDEN_PRESENT';
  const goesToNote = c.goesTo ? `; it belongs at ${c.goesTo}` : '';
  return { code: own, level: 'error', path: file, slot: c.slot, goesTo: c.goesTo, message: `${file} is tracked but ${c.slot} is forbidden in the tree${goesToNote}` };
}

function pathStatusFinding(file: string, resolver: Resolver): PathFinding | null {
  const workFinding = starciworkFinding(file, resolver);
  if (workFinding) return workFinding;
  const c = resolver.classifyPath(file);
  if (c.status === 'no-slot') {
    const nearestNote = c.nearest ? `; nearest slot ${c.nearest.slot} (${c.nearest.pattern}), matched ${c.nearest.matchedPrefix || '.'} then expected ${c.nearest.expectedNext ?? 'nothing'}` : '';
    return { code: 'HFS_SLOT_UNDECLARED', level: 'error', path: file, nearest: c.nearest, message: `${file} matches no slot${nearestNote}` };
  }
  if (c.status === 'ambiguous') return { code: 'HFS_SLOT_AMBIGUOUS', level: 'error', path: file, candidates: c.candidates, message: `${file} is owned equally by ${c.candidates.map((x) => (x as { slot?: string }).slot ?? x).join(', ')}` };
  if (c.status === 'not-enabled') return { code: 'HFS_SLOT_NOT_ENABLED', level: 'error', path: file, slot: c.slot, message: `${file} belongs to ${c.slot}, an opt-in slot hfs.json neither lists in optionalSlots nor implies through an app kind` };
  if (c.status === 'forbidden') return forbiddenPathFinding(file, c, resolver);
  if (c.tracking === 'ignored') return { code: 'HFS_TRACKED_MUST_BE_IGNORED', level: 'error', path: file, slot: c.slot, message: `${file} is tracked but ${c.slot} must be gitignored` };
  return null;
}

/** The Work boundary, read from app.starciwork's admission list, including paths a narrower slot owns. */
export function starciworkFinding(file: string, resolver: Resolver, { dir = false }: { dir?: boolean } = {}): PathFinding | null {
  if (!resolver.slot('app.starciwork')) return null;
  const p = resolver.classifyPath(file).path;
  if (!p.startsWith('.starciwork/')) return null;
  // A directory is admitted when the slot admits any file below it (`brand/**`), the record it holds (`concepts/index.yaml`) or its
  // README (`prompts/README.md` of `prompts/**/*.md`).
  const admits = (probe: string): boolean => {
    const admitted = allowsFile(resolver, probe);
    return admitted?.slot === 'app.starciwork' && admitted.allowed;
  };
  if (dir ? admits(`${p}/.probe`) || admits(`${p}/index.yaml`) || admits(`${p}/README.md`) : admits(p)) return null;
  return { code: 'HFS_STARCIWORK_FORBIDDEN', level: 'error', path: p, slot: 'app.starciwork', message: `${p}: .starciwork holds only workspace.yaml, master-plan.yaml, brand/, the concepts (concepts/README.md and concepts/<topic>.md; the records concepts/index.yaml and concepts/<name>/index.yaml of an app that still keeps them) and the app's own authoring prompts (prompts/**/*.md) (plus .gitignore); remove this path (per-feature Work documents are retired; full also admits shell/, _resources/ and _derived/)` };
}

/** Local Work leftovers, including metadata ignored by an old .gitignore. */
export function starciworkTreeFindings(repoRoot: string, resolver: Resolver, tracked: string[]): PathFinding[] {
  if (!resolver.slot('app.starciwork')) return [];
  let entries: fs.Dirent[] = [];
  try { entries = fs.readdirSync(path.join(repoRoot, '.starciwork'), { withFileTypes: true }); } catch { /* Work is optional. */ }
  const trackedSet = new Set(tracked);
  return entries.flatMap(entry => {
    const file = `.starciwork/${entry.name}`;
    if (trackedSet.has(file)) return [];
    const finding = starciworkFinding(file, resolver, { dir: entry.isDirectory() });
    return finding ? [finding] : [];
  });
}

/** The findings of the slot manifest over `files` (repository-relative tracked paths) of a repository of `profile`. */
export function pathFindings({ files, resolver, profile }: { files: string[]; resolver: Resolver; profile: string }): PathFinding[] {
  const findings: PathFinding[] = [];
  for (const file of files) {
    if (profile === 'fe' && isFeTestPath(file)) continue;   // a test path of a front end is FE_NO_TESTS's, the one finding of that file
    const finding = pathStatusFinding(file, resolver);
    if (finding) findings.push(finding);
  }

  if (profile === 'be') findings.push(...sourceFormFindings({ files, resolver }), ...specPlacementFindings({ files, resolver }));
  // The app root (scripts/, CI, hooks) holds no test layer: a spec there is the same finding as a spec of an operational script.
  else if (profile === APP_SCOPE) findings.push(...specPlacementFindings({ files, resolver }));
  // The lint canon's project graph serves these findings on a TypeScript file; the origin keeps them apart from the machine's.
  return findings.map((finding) => ({ ...finding, origin: 'repo' }));
}
