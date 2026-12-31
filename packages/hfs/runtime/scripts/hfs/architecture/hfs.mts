import fs from 'node:fs';
import path from 'node:path';
import { lsFiles } from '../../api/git/ls-files.mjs'; import { revParseQuery } from '../../api/git/rev-parse-query.mjs'; import { configGet } from '../../api/git/config-get.mjs'; import { gitOutputOf } from '../../lib/git.mjs';
import { braceVariants } from '../../lib/glob.mjs';
import { hooksDirState } from '../../lib/git-hooks-dir.mjs';
import { createSlotResolver, loadSlotManifest, openHfs } from '../slot/slots.mjs';
import type { Resolver } from '../slot/slots.mjs';
import { APP_KIND } from '../slot/manifest-shape.mjs';
import { isFeTestPath } from '../rules/test/fe-no-tests.mjs';
import { byCodeUnit } from '../../lib/list.mjs';
import type { ArchitectureConfig } from './config.mjs';
import type { ArchitectureViolation } from './hfs-graph.mjs';
import { checkRepoPresentationImpl } from './presentation.mjs';
import { e2eInAutomaticGate, testTreesOutOfDefaultProgram } from './automatic-gates.mjs';
/**
 * HFS repository-tree check (packages/hfs/catalog/slot): every StarCi repository is an
 * apps/<app>/ monorepo on npm with a fixed root-entry allowlist; backend composition lives in
 * apps/<app>/src and shared source under src/{features,modules,tests} with the three module tiers
 * domain/platform/integrations; frontend source lives only under apps/<app>/src. The judged tree is
 * the tracked one (`git ls-files` from the target root); a target outside a work tree falls back to
 * the filesystem view so fixtures and un-tracked checkouts are judged the same way.
 */

export const HFS_RULE_IDS = [
  'HFS_APPS_REQUIRED',
  'HFS_E2E_IN_AUTOMATIC_GATE',
  'HFS_HOOKS_NOT_INSTALLED',
  'HFS_HOOKS_PATH_REDIRECTED',
  'HFS_PACKAGE_MANAGER_MIXED',
  'HFS_README_INVALID',
  'HFS_ROOT_MARKDOWN_FORBIDDEN',
  'HFS_ROOT_SRC_FORBIDDEN_FE',
  'HFS_STACKS_IN_SIDE',
];

/** Records one finding at a repository-relative entry. */
type Finding = (ruleId: string, entry: string, message: string) => void;

/** The shape of the uniform tree view (see treeView). */
interface TreeView {
  source: 'git' | 'fs';
  top: string[];
  children: (dir: string) => string[];
  hasDir: (dir: string) => boolean;
  hasFile: (file: string) => boolean;
  files: () => string[];
}

/** The part of the layout contract the tree check reads; `checkHfsWithoutConfig` has only the root and the kinds. */
type HfsConfig = Pick<ArchitectureConfig, 'root'> & Partial<Pick<ArchitectureConfig, 'kinds' | 'hfs'>>;

/** What one side-folder tree check shares across its steps. */
interface HfsState {
  config: HfsConfig;
  tree: TreeView;
  violations: ArchitectureViolation[];
  finding: Finding;
  backend: boolean;
  frontend: boolean;
  profile: string;
  resolver: Resolver;
}

const NON_NPM_ENTRIES =new Set(['pnpm-lock.yaml', 'pnpm-workspace.yaml', 'yarn.lock', 'bun.lock', 'bun.lockb']);
const HUSKY_HOOKS_PATH = /^\.husky(?:\/_)?\/?$/u;
const NODE_ENTRIES_SKIPPED = new Set(['node_modules', '.git']);

/** The slot resolver of a side folder: the caller's, else the side view its app's hfs.json declares, else the profile's slots with no app declared. */
function resolverOf(root: string, profile: string, given: Resolver | undefined): Resolver {
  if (given) return given;
  try { return openHfs({ repoRoot: root }); } catch { /* an invalid hfs.json is HFS_DECLARATION_INVALID's finding, judged elsewhere */ }
  const manifest = loadSlotManifest();
  return createSlotResolver(manifest, { hfs: manifest.major, kind: APP_KIND, project: '', profile, side: profile, apps: [], optionalSlots: [], connections: [], reads: [], manifestVersion: manifest.version });
}

/**
 * Whether the given root is the top level of its own Git work tree. An example under a runtime clone is a directory of
 * that clone, not a work tree of its own: the clone's hooks and root are not the example's. A directory outside any work
 * tree is not a top level either.
 */
function ownsGitTopLevel(root: string): boolean {
  try {
    const top = gitOutputOf(revParseQuery(['--show-toplevel'], { cwd: root }), 'git rev-parse --show-toplevel').trim();
    const same = (a: string, b: string) => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b);
    return same(fs.realpathSync(path.resolve(top)), fs.realpathSync(path.resolve(root)));
  } catch {
    return false;
  }
}

/**
 * The hooks of the checked root: core.hooksPath stays husky's (HFS_HOOKS_PATH_REDIRECTED), and the folder it names holds
 * installed hooks in this checkout (HFS_HOOKS_NOT_INSTALLED, scripts/lib/git-hooks-dir.mts). An unset key judges nothing: a CI
 * checkout installs without hooks. A directory that is not the top level of its own work tree has no hooks of its own: the
 * check is not applicable there.
 */
function hooksPathNotRedirected({ root, finding }: { root: string; finding: Finding }) {
  if (!ownsGitTopLevel(root)) return { status: 'not-applicable', reason: 'the checked root is not the top level of its own Git work tree, so it has no hooks of its own' };
  const set = configGet(root, 'core.hooksPath', { local: true });
  if (!set.ok) return { status: 'checked' }; // key not set: nothing is redirected
  const value = String(set.stdout ?? '').trim();
  if (!value) return { status: 'checked' };
  if (!HUSKY_HOOKS_PATH.test(value.replaceAll('\\', '/'))) {
    finding('HFS_HOOKS_PATH_REDIRECTED', '.git/config', `core.hooksPath is set to ${value} in this clone. Unset it (git config --local --unset core.hooksPath) and let husky own the hooks; a redirected path skips the pre-push gate.`);
    return { status: 'checked' };
  }
  const hooks = hooksDirState(root, value);
  if (hooks.state !== 'installed') {
    const what = ({ missing: 'does not exist', empty: 'holds no installed hook (husky never ran here)', unreadable: `cannot be read (${hooks.state === 'unreadable' ? hooks.error : undefined})` } as Record<string, string>)[hooks.state];
    finding('HFS_HOOKS_NOT_INSTALLED', value, `core.hooksPath is ${value}, but that folder ${what} in this checkout, so git runs no pre-push gate and a push goes unjudged. Install the hooks before committing: run \`npm ci\` at the app root (its \`prepare\` script is the app's hook installer), or \`npm run prepare\` after an install with --ignore-scripts, which alone never installs them.`);
  }
  return { status: 'checked', hooks: hooks.state };
}

/** The tracked paths under the given root, relative to it: the pathspec keeps a nested directory from listing the paths of its enclosing clone. */
function gitPaths(root: string): string[] | null {
  try {
    // An empty index is still a Git tree. Falling back to disk in that case would count
    // untracked build output as repository content.
    gitOutputOf(revParseQuery(['--is-inside-work-tree'], { cwd: root }), 'git rev-parse --is-inside-work-tree');
    const out = gitOutputOf(lsFiles(['--cached', '-z', '--', '.'], { cwd: root, maxBuffer: 256 * 1024 * 1024 }), 'git ls-files');
    return out.split('\0').filter(Boolean);
  } catch {
    return null;
  }
}

function fsHasDir(root: string, relative: string): boolean {
  try { return fs.statSync(path.join(root, ...relative.split('/'))).isDirectory(); } catch { return false; }
}

function fsHasFile(root: string, relative: string): boolean {
  try { return fs.statSync(path.join(root, ...relative.split('/'))).isFile(); } catch { return false; }
}

function fsChildren(root: string, relative: string): string[] {
  try {
    return fs.readdirSync(path.join(root, ...relative.split('/')), { withFileTypes: true })
      .map((entry) => entry.name);
  } catch {
    return [];
  }
}

function fsFiles(root: string, relative = ''): string[] {
  const out: string[] = [];
  for (const name of fsChildren(root, relative || '.')) {
    if (NODE_ENTRIES_SKIPPED.has(name)) continue;
    const child = relative ? `${relative}/${name}` : name;
    if (fsHasDir(root, child)) out.push(...fsFiles(root, child));
    else out.push(child);
  }
  return out;
}

/** The tree view of a list of tracked paths (posix, root-relative): what the git view answers, for a list already in hand. */
export function trackedTreeView(tracked: string[]): TreeView {
  const files = new Set(tracked);
  return {
    source: 'git',
    top: [...new Set(tracked.map((file) => file.split('/')[0] as string))],
    children: (dir) => {
      const prefix = `${dir}/`;
      const names = new Set<string>();
      for (const file of tracked) if (file.startsWith(prefix)) names.add(file.slice(prefix.length).split('/')[0] as string);
      return [...names];
    },
    hasDir: (dir) => tracked.some((file) => file.startsWith(`${dir}/`)),
    hasFile: (file) => files.has(file),
    files: () => tracked,
  };
}

/** Uniform tree view: top entries plus children(dir)/hasDir/hasFile answers over posix relatives. */
function treeView(root: string): TreeView {
  const tracked = gitPaths(root);
  if (tracked !== null) return trackedTreeView(tracked);
  return {
    source: 'fs',
    top: fsChildren(root, '.'),
    children: (dir) => fsChildren(root, dir),
    hasDir: (dir) => fsHasDir(root, dir),
    hasFile: (file) => fsHasFile(root, file),
    files: () => fsFiles(root),
  };
}

/** Presentation checks shared by the product HFS gate and this runtime's own standalone gate. */
export function checkRepoPresentation({ root, runtime = false, tree = treeView(root), profile = 'app' }: { root: string; runtime?: boolean; tree?: TreeView; profile?: string }) {
  return checkRepoPresentationImpl({ root, runtime, tree, profile, nonNpmEntries: NON_NPM_ENTRIES });
}
function checkSideRootEntry(state: HfsState, entry: string) {
  const { profile, frontend, backend, finding } = state;
  if (NON_NPM_ENTRIES.has(entry) || /\.md$/iu.test(entry)) return;
  if (entry === '.starcistacks') { finding('HFS_STACKS_IN_SIDE', entry, `The ${profile} side must not hold .starcistacks; stack declarations and sealed custody live in the app root .starcistacks.`); return; }
  if (frontend && !backend) {
    if (entry === 'src') { finding('HFS_ROOT_SRC_FORBIDDEN_FE', entry, 'The fe side keeps source only under apps/<app>/src; the fe/src/ tree must move.'); return; }
    if (isFeTestPath(entry) || isFeTestPath(`${entry}/x`)) return;
  }
}

function checkSideRootEntries(state: HfsState) {
  // The README, the hooks, the workflows and the scripts are the app root's (checkAppRoot); a side folder is judged as the old
  // repository root it stands for, less those.
  for (const entry of [...state.tree.top].sort(byCodeUnit)) checkSideRootEntry(state, entry);
}

function checkApplications(state: HfsState): string[] {
  const { tree, finding } = state;
  const apps = tree.children('apps').sort(byCodeUnit);
  if (!tree.hasDir('apps') || apps.length === 0)
    finding('HFS_APPS_REQUIRED', 'apps', 'Every HFS repository is an apps/<app>/ monorepo; apps/ must hold at least one application.');
  return apps;
}

export function checkHfs(config: HfsConfig) {
  const kinds = config.kinds ?? [];
  const backend = kinds.includes('backend');
  const frontend = kinds.includes('frontend');
  if (!backend && !frontend) return { violations: [], coverage: { status: 'not-applicable' } };
  const tree = treeView(config.root);
  const violations: ArchitectureViolation[] = [];
  const finding: Finding = (ruleId, entry, message) => violations.push({ ruleId, path: entry, line: 1, column: 1, message });
  const profile = backend ? 'be' : 'fe';
  const resolver = resolverOf(config.root, profile, config.hfs);
  const state: HfsState = { config, tree, violations, finding, backend, frontend, profile, resolver };
  checkSideRootEntries(state);
  const apps = checkApplications(state);
  if (backend) testTreesOutOfDefaultProgram({ root: config.root, tree, finding });
  return {
    violations,
    coverage: { status: 'checked', source: tree.source, rootEntries: tree.top.length, apps, ruleIds: [...HFS_RULE_IDS] },
  };
}

/**
 * The HFS tree check of the app root (`resolver` is the app's): the README, the root entries the app-root slots allow and require,
 * the automatic gates (hooks, the root scripts they call, the workflows) and the hooks path. `starci app check` runs it once per app; the
 * machine runs checkHfs once per side folder.
 */
export function checkAppRoot({ root, resolver, tree = treeView(root) }: { root: string; resolver: Resolver; tree?: TreeView }) {
  const violations: ArchitectureViolation[] = [];
  const finding: Finding = (ruleId, entry, message) => violations.push({ ruleId, path: entry, line: 1, column: 1, message });
  violations.push(...checkRepoPresentation({ root, tree, profile: 'app' }).violations);
  const jestConfig = resolver.sides ? `be/${[...braceVariants(resolver.slot('be.tool-config')?.path ?? '')].find((file: string) => file.startsWith('jest.config.'))}` : null;
  e2eInAutomaticGate({ root, tree, jestConfig, finding });
  const hooksPath = hooksPathNotRedirected({ root, finding });
  return { violations, coverage: { status: 'checked', source: tree.source, hooksPath, rootEntries: tree.top.length } };
}

/** Keep tree findings visible even when the TypeScript architecture config is invalid. */
export function checkHfsWithoutConfig(repositoryRoot: string) {
  let root: string;
  try { root = fs.realpathSync(path.resolve(repositoryRoot)); } catch {
    return { violations: [], coverage: { status: 'unavailable', reason: 'repository root is unavailable' } };
  }
  let kinds: string[] = [];
  try {
    const opened = openHfs({ repoRoot: root });
    // The app root is judged by checkAppRoot; a side folder by its side's tree check.
    if (opened.repo.profile === 'app') return checkAppRoot({ root, resolver: opened });
    if (opened.repo.profile === 'be') kinds = ['backend'];
    else if (opened.repo.profile === 'fe') kinds = ['frontend'];
  } catch { /* A malformed hfs.json remains an HFS_DECLARATION_INVALID error. */ }
  if (!kinds.length) {
    try {
      const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
      const deps = { ...pkg.dependencies, ...pkg.devDependencies };
      if (deps['@nestjs/core']) kinds.push('backend');
      if (deps.next) kinds.push('frontend');
    } catch { /* The architecture error still reports the missing input. */ }
  }
  return checkHfs({ root, kinds });
}
