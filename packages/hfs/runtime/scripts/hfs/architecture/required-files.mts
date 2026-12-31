import fs from 'node:fs';
import path from 'node:path';
import { lsFiles } from '../../api/git/ls-files.mjs';
import { revParseQuery } from '../../api/git/rev-parse-query.mjs';
import { gitOutputOf } from '../../lib/git.mjs';
import { trimTrailingSlashes } from '../trailing-slashes.mjs';
import { requiredFileApplies } from '../slot-required.mjs';
import type { OwnerUnit, RequiredMinimum, RequiredPaths, Resolver, ScopeResolver } from '../slots.mjs';
import type { ArchitectureConfig, TypeScriptApi } from './config.mjs';
import type { GitSpawnResult } from '../../lib/git.mjs';
import type { Violation } from './ast-walks.mjs';

/** The repository tree as file and directory sets over posix relatives. */
export interface RepositoryTree {
  files: Set<string>;
  directories: Set<string>;
}

/** The slot resolver of one scope the architecture checkers read: the owner type from slots.mts. */
export type SlotResolver = ScopeResolver;

/** One required target of one slot instance. */
interface Requirement {
  slot: string;
  target: string;
  root: string;
}

type Judged = (slotId: string) => boolean;
type Report = (ruleId: string, target: string, slotId: string, root: string, extra: Record<string, unknown>, message: string) => void;

/**
 * HFS check 5: the files and directories the slot manifest requires (packages/hfs/catalog/slot `requires`,
 * `requiredInstances`, `minInstances`, required app kinds) must exist in the repository tree. Everything is read through the
 * resolver of scripts/hfs/slots.mts; nothing here names a path.
 *
 *   FE_ERROR_BOUNDARY_MISSING    a fe.app.next app lacks global-error, error, not-found or loading under src/app
 *   HFS_REQUIRED_FILE_MISSING    any other required file or directory of any slot (backend app, feature, domain, integrations and
 *                                platform instances, a required platform instance such as config or logging, packages, fe modules,
 *                                i18n, api ...), and a minimum (no api app, no feature, no next app) which is reported once at hfs.json
 *
 * Slots of tier none (README, root config, .starcistacks) belong to the slot check; fe.app.next is the one
 * tier-none slot judged here. The tree is the tracked one (`git ls-files` from the repository root, minus files deleted
 * on disk), else the filesystem without node_modules, .git, dist and .next.
 */
export const REQUIRED_FILE_RULE_IDS = ['FE_ERROR_BOUNDARY_MISSING', 'HFS_REQUIRED_FILE_MISSING'];

const SKIPPED_DIRECTORIES = new Set(['node_modules', '.git', 'dist', '.next']);
const ERROR_BOUNDARY_FILE = /^(?:global-error|error|not-found|loading)\.tsx$/u;
const ALSO_JUDGED_TIER_NONE = new Set(['fe.app.next']);

function gitFiles(root: string): string[] | null {
  try {
    // gitOutputOf threw unless git exited 0, whose stdout is text
    const run = (call: (args: string[], options: { cwd: string; maxBuffer: number }) => GitSpawnResult, args: string[]): string => gitOutputOf(call(args, { cwd: root, maxBuffer: 256 * 1024 * 1024 })) as string;
    run(revParseQuery, ['--is-inside-work-tree']);
    const deleted = new Set(run(lsFiles, ['--deleted', '-z', '--', '.']).split('\0').filter(Boolean));
    return run(lsFiles, ['--cached', '-z', '--', '.']).split('\0').filter(file => file && !deleted.has(file));
  } catch {
    return null;
  }
}

/** The files git does not track yet and does not ignore; none where there is no git (the tree is then the whole disk). */
export function newFilesOf(root: string): string[] {
  try {
    return (gitOutputOf(lsFiles(['--others', '--exclude-standard', '-z', '--', '.'], { cwd: root, maxBuffer: 256 * 1024 * 1024 })) as string).split('\0').filter(Boolean);
  } catch (error) {
    // in a repository no answer is not "no new file"
    if (inRepository(root)) throw error;
    return [];
  }
}

const inRepository = (folder: string): boolean => fs.existsSync(path.join(folder, '.git')) || (path.dirname(folder) !== folder && inRepository(path.dirname(folder)));

function diskFiles(root: string, relative = ''): string[] {
  const out: string[] = [];
  let entries: fs.Dirent[];
  try { entries = fs.readdirSync(path.join(root, ...relative.split('/').filter(Boolean)), { withFileTypes: true }); } catch { return out; }
  for (const entry of entries) {
    if (SKIPPED_DIRECTORIES.has(entry.name)) continue;
    const child = relative ? `${relative}/${entry.name}` : entry.name;
    if (entry.isDirectory()) out.push(...diskFiles(root, child));
    else out.push(child);
  }
  return out;
}

let runTrees: Map<string, RepositoryTree> | null = null;

/** Runs `run` with one tree read per root: every checker of one machine run shares the repository listing instead of spawning git again. */
export function withTreeCache<T>(run: () => T): T {
  const outer = runTrees;
  runTrees = outer ?? new Map();
  try {
    return run();
  } finally {
    runTrees = outer;
  }
}

function readTree(root: string): RepositoryTree {
  const list = gitFiles(root) ?? diskFiles(root);
  const files = new Set(list);
  const directories = new Set<string>();
  for (const file of list) {
    const parts = file.split('/');
    for (let i = 1; i < parts.length; i += 1) directories.add(parts.slice(0, i).join('/'));
  }
  return { files, directories };
}

/** The repository tree as file and directory sets over posix relatives. */
export function treeOf(root: string): RepositoryTree {
  if (!runTrees) return readTree(root);
  let tree = runTrees.get(root);
  if (!tree) {
    tree = readTree(root);
    runTrees.set(root, tree);
  }
  return tree;
}

/**
 * The prelude every tree-walking architecture checker shares: the input's config/graph/context, the compiler,
 * the slot resolver and the tracked repository tree.
 */
export function checkerScope<Graph extends { resolver: Resolver }, Context extends { ts: TypeScriptApi }>(
  { config, graph, context }: { config: ArchitectureConfig; graph: Graph; context: Context }): { config: ArchitectureConfig; graph: Graph; context: Context; ts: TypeScriptApi; resolver: Graph['resolver']; tree: RepositoryTree } {
  return { config, graph, context, ts: context.ts, resolver: graph.resolver, tree: treeOf(config.root) };
}

const rootOfTarget = (target: string): string => {
  if (target.endsWith('/')) return trimTrailingSlashes(target);
  const parent = path.posix.dirname(target);
  return parent === '.' ? '' : parent;
};

function ruleFor(slotId: string, target: string, rootExists: boolean): string {
  if (slotId === 'fe.app.next' && rootExists && ERROR_BOUNDARY_FILE.test(path.posix.basename(trimTrailingSlashes(target)))) return 'FE_ERROR_BOUNDARY_MISSING';
  return 'HFS_REQUIRED_FILE_MISSING';
}

function slotIsJudged(resolver: Resolver, slotId: string): boolean {
  const slot = resolver.slot(slotId);
  return slot != null && (slot.tier !== 'none' || ALSO_JUDGED_TIER_NONE.has(slotId));
}

function addRequirement(requirements: Map<string, Requirement>, slot: string, target: string, root: string): void {
  if (!requirements.has(target)) requirements.set(target, { slot, target, root });
}

function collectDeclaredRequirements(declared: RequiredPaths, requirements: Map<string, Requirement>, instances: Set<string>, judged: Judged): void {
  const currentRoot = new Map<string, string>();
  for (const item of declared.paths) {
    if (!judged(item.slot)) continue;
    if (item.via !== 'requires') {
      const root = rootOfTarget(item.path);
      currentRoot.set(item.slot, root);
      instances.add(`${item.slot}|${root}`);
      addRequirement(requirements, item.slot, item.path, root);
    } else {
      addRequirement(requirements, item.slot, item.path, currentRoot.get(item.slot) ?? '');
    }
  }
}

function addInstanceRequirements(resolver: Resolver, classified: { slot: string; root: string }, representative: string,
  requirements: Map<string, Requirement>, instances: Set<string>, seenInstances: Set<string>, judged: Judged): void {
  const { slot: slotId, root } = classified;
  const key = `${slotId}|${root}`;
  if (seenInstances.has(key) || !judged(slotId)) return;
  seenInstances.add(key);
  instances.add(key);
  for (const target of resolver.requiredFiles(representative)) addRequirement(requirements, slotId, target, root);
}

function addOwnerRequirements(resolver: Resolver, owner: OwnerUnit, requirements: Map<string, Requirement>, instances: Set<string>,
  seenInstances: Set<string>, judged: Judged): void {
  const key = `${owner.slot}|${owner.root}`;
  const ownerSlot = resolver.slot(owner.slot);
  // judged() already answered false for a slot the resolver does not know
  if (seenInstances.has(key) || !judged(owner.slot) || !ownerSlot || !resolver.slotEnabled(ownerSlot)) return;
  seenInstances.add(key);
  instances.add(key);
  for (const entry of ownerSlot.requires ?? []) {
    const rooted = entry.startsWith('/');
    const filled = (rooted ? entry.slice(1) : entry).replace(/<([A-Za-z][A-Za-z0-9-]*)>/g, (whole: string, name: string) => owner.bindings[name] ?? whole);
    addRequirement(requirements, owner.slot, rooted || !owner.root ? filled : `${owner.root}/${filled}`, owner.root);
  }
}

function noteInstance(found: Map<string, Set<string>>, slotId: string, root: string): void {
  let roots = found.get(slotId);
  if (!roots) {
    roots = new Set();
    found.set(slotId, roots);
  }
  roots.add(root);
}

/** A file directly in the folder that holds the instances of a folder slot is no instance; that it lies there is another rule's finding (BE_KIND_EMPTY). */
export const liesBesideInstances = (resolver: Resolver, file: string, slotId: string, root: string): boolean => root === file && resolver.slot(slotId)?.path.endsWith('/') === true;

function collectTreeRequirements(tree: RepositoryTree, resolver: Resolver, requirements: Map<string, Requirement>, instances: Set<string>,
  judged: Judged): Map<string, Set<string>> {
  const seenInstances = new Set<string>();
  const found = new Map<string, Set<string>>(); // slot -> Set(root) of instances seen while walking
  for (const file of tree.files) {
    const classified = resolver.classifyPath(file);
    if (classified.status === 'owned' && classified.slot && !liesBesideInstances(resolver, file, classified.slot, classified.root)) {
      noteInstance(found, classified.slot, classified.root);
      addInstanceRequirements(resolver, { slot: classified.slot, root: classified.root }, file, requirements, instances, seenInstances, judged);
    }
    const owner = resolver.ownerOf(file);
    if (owner && !liesBesideInstances(resolver, file, owner.slot, owner.root)) {
      noteInstance(found, owner.slot, owner.root);
      // an owner root may classify to a more specific slot (modules/i18n) or a nested one, so expand the owner slot's own requires
      addOwnerRequirements(resolver, owner, requirements, instances, seenInstances, judged);
    }
  }
  return found;
}

function requirementExists(tree: RepositoryTree, target: string): boolean {
  return target.endsWith('/') ? tree.directories.has(trimTrailingSlashes(target)) : tree.files.has(target);
}

function reportMissingRequirement(requirement: Requirement, tree: RepositoryTree, report: Report): void {
  if (requirementExists(tree, requirement.target) || !requiredFileApplies(requirement.slot, requirement.target, tree.files)) return;
  const rootExists = !requirement.root || tree.directories.has(requirement.root);
  if (!rootExists) {
    report(ruleFor(requirement.slot, requirement.target, false), requirement.root, requirement.slot, requirement.root, { kind: 'directory' },
      `Required directory ${requirement.root} (slot ${requirement.slot}) does not exist; the slot manifest requires it, along with what it holds.`);
    return;
  }
  const kind = requirement.target.endsWith('/') ? 'directory' : 'file';
  const rootNote = requirement.root ? ` (${requirement.root})` : '';
  report(ruleFor(requirement.slot, requirement.target, true), trimTrailingSlashes(requirement.target), requirement.slot, requirement.root, { kind },
    `Required ${kind} ${trimTrailingSlashes(requirement.target)} is missing; slot ${requirement.slot} requires it in every instance${rootNote}.`);
}

function reportMissingRequirements(requirements: Map<string, Requirement>, tree: RepositoryTree, report: Report): void {
  for (const requirement of requirements.values()) reportMissingRequirement(requirement, tree, report);
}

interface RepoAppEntry {
  kind: string;
  transports?: readonly string[];
}

const satisfiesAppKindMinimum = (app: RepoAppEntry, requiredKind: string): boolean => {
  if (app.kind === requiredKind) return true;
  return requiredKind === 'api' && app.kind === 'server' && Array.isArray(app.transports) && app.transports.some(transport => transport === 'http' || transport === 'graphql');
};

function reportMinimumRequirements(minimums: RequiredMinimum[], resolver: Resolver, judged: Judged, found: Map<string, Set<string>>, report: Report): void {
  for (const minimum of minimums) {
    if (!judged(minimum.slot)) continue;
    const appKind = minimum.appKind;
    const count = appKind !== undefined
      ? resolver.repo.apps.filter(app => satisfiesAppKindMinimum(app, appKind)).length
      : (found.get(minimum.slot)?.size ?? 0);
    if (count >= minimum.min) continue;
    const appKindNote = minimum.appKind ? ' (an app of kind ' + minimum.appKind + ' declared in hfs.json)' : '';
    report('HFS_REQUIRED_FILE_MISSING', 'hfs.json', minimum.slot, '', { minimum: minimum.min, found: count },
      `Slot ${minimum.slot} needs at least ${minimum.min} instance${minimum.min === 1 ? '' : 's'}${appKindNote}; the repository has ${count}.`);
  }
}

export interface RequiredFilesResult {
  violations: Violation[];
  coverage: { status: 'checked'; instances: number; requirements: number; missing: number };
}

export function checkRequiredFiles({ config, graph }: { config: ArchitectureConfig; graph?: { resolver?: Resolver } | null }): RequiredFilesResult {
  const resolver: Resolver =graph?.resolver ?? config.hfs;
  const tree = treeOf(config.root);
  const judged: Judged = slotId => slotIsJudged(resolver, slotId);

  const requirements = new Map<string, Requirement>(); // repository-relative target (as written, dirs end with /) -> {slot, target, root}
  const instances = new Set<string>();
  const declared = resolver.requiredPaths();
  collectDeclaredRequirements(declared, requirements, instances, judged);

  const found = collectTreeRequirements(tree, resolver, requirements, instances, judged);

  const violations: Violation[] = [];
  const reported = new Set<string>();
  const report: Report = (ruleId, target, slotId, root, extra, message) => {
    const key = `${ruleId}|${target}`;
    if (reported.has(key)) return;
    reported.add(key);
    violations.push({ ruleId, path: target, slot: slotId, ...(root ? { root } : {}), ...extra, message });
  };
  reportMissingRequirements(requirements, tree, report);

  reportMinimumRequirements(declared.minimums, resolver, judged, found, report);

  return { violations, coverage: { status: 'checked', instances: instances.size, requirements: requirements.size, missing: violations.length } };
}
