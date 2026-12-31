// fe-layout.mts - where a front-end file may lie and what its folder and its route slot fix: the folders of surfaces, components and
// routes, the source roots, the files a slot holds, the error boundaries, route handlers, shared packages and the grammar ladder.
import path from 'node:path';
import { allowsFile } from '../../../slot/allows.mjs';
import { checkGrammarLibraries, type TierMatrixEntry } from '../../../architecture/component-tiers.mjs';
import { checkFeSlotAllows } from '../../../architecture/fe-slot-allows.mjs';
import { frameworkPinnedRootFiles } from '../../../architecture/framework-pinned.mjs';
import { declaredEntryNamesBeside, ENTRIES_FOLDER, entryNameOfFile } from '../../../architecture/package-entries.mjs';
import { checkPackageShape } from '../../../architecture/package-shape.mjs';
import { checkRequiredFiles } from '../../../architecture/required-files.mjs';
import type { Judging, TreeRule } from '../../rule.mjs';
import { atOf, type At, type Skeleton, type Value } from '../../skeleton.mjs';
import { belowRoot, feTreeOf, inSlot, isComponentFile, lineStart, referencesOf, TOP, type FeFile, type FeTree } from './fe-kit.mjs';

const SOURCE_FORM = 'FE_SOURCE_FORM';

/** Folders whose contents are not component code, whatever they are nested inside. */
const NON_COMPONENT_FOLDERS = new Set(['constants', 'utils', 'types', 'hooks']);
/** The component a route slot file default-exports takes the slot's own name. */
const ROUTE_SLOT_NAME: Readonly<Record<string, string>> = {
  page: 'Page', layout: 'Layout', template: 'Template', loading: 'Loading', error: 'ErrorBoundary', 'global-error': 'GlobalError', 'not-found': 'NotFound',
};
const TIER_MARKERS: Readonly<Record<string, string>> = {
  blocks: 'block', branches: 'branch', composites: 'composite', frames: 'frame', layouts: 'layout', leaves: 'leaf', overlays: 'overlay', pages: 'page',
};
/** A specifier that names a shape record or its data (contexts/app/brand.md), whatever way it is written. */
const SHAPE_FILE_SPECIFIER = /(?:^|\/)shape\.(?:json|yaml)(?:\?.*)?$/u;

/** A page, layout or overlay folder holds its entry, drawing and styles directly and nothing else. */
const surfaceFolder = (file: FeFile): string | null => {
  if (file.slot !== 'fe.feature') return null;
  const below = belowRoot(file).split('/');
  const overlay = file.kind === 'overlays';
  if (overlay && below.length < 2) return null;
  const name = overlay ? below[0] : file.bindings['name'];
  const rest = overlay ? below.slice(1).join('/') : below.join('/');
  if (!rest.includes('/') && file.role !== null) return null;
  return `\`${file.kind}/${name}/\` contains \`${rest}\` - a surface folder holds \`component.tsx\`, \`index.tsx\`, and an optional \`classNames.ts\`. A component of its own goes to \`blocks/<category>/\`, a fetch to \`hooks/\`, a pure helper to \`modules/utils/\`, a shape to \`modules/types/\`.`;
};

const helperFolder = (file: FeFile): string | null => {
  if (!isComponentFile(file)) return null;
  const dirs = belowRoot(file).split('/').slice(0, -1);
  // A package owner sits at the package root, so its `src/<layer>/<name>` prefix is not part of the owner.
  const inside = file.slot === 'fe.package.ui' ? dirs.slice(3) : dirs;
  const folder = inside.find(name => NON_COMPONENT_FOLDERS.has(name));
  return folder ? `\`${folder}/\` under a component owner - this is not component code. A fetch is a \`hooks/\`, a pure function a \`modules/utils/\`, a shape a \`modules/types/\`, copy or a config map a \`resources/\`.` : null;
};

/** The folder sitting where a component layer is expected but is not one (`components/shells/`), or null. */
const unknownLayer = (fe: FeTree, file: FeFile): string | null => {
  const found = fe.place(file.rel);
  if (found.status === 'no-slot' && found.nearest?.slot === 'fe.components') {
    const prefix = found.nearest.matchedPrefix ?? '';
    return file.rel.startsWith(`${prefix}/`) ? file.rel.slice(prefix.length + 1).split('/')[0] ?? null : null;
  }
  if (file.slot !== 'fe.package.ui' || file.kind !== null) return null;
  const [folder, layer, ...rest] = belowRoot(file).split('/');
  return folder === 'src' && rest.length > 0 ? layer ?? null : null;
};

/** With two or more apps the shared package stops below the block, and an app holds no layer the declared package owns. */
const sideOfTier = ({ tree }: Judging, fe: FeTree, file: FeFile): string | null => {
  const { config } = tree;
  if (config.apps.length < 2) return null;
  const shared = config.hfs.slot('fe.package.ui');
  const sharedKinds: readonly string[] = shared?.kinds ?? [];
  const folder = unknownLayer(fe, file);
  if (file.slot === 'fe.package.ui' && folder !== null) {
    const featureTiers = [...config.hfs.slot('fe.components')?.layers ?? [], ...config.hfs.slot('fe.feature')?.kinds ?? []];
    if (featureTiers.includes(folder) && !sharedKinds.includes(folder)) {
      return `\`${folder}/\` knows a feature, so it belongs to the app that owns that feature, not to the shared package. Move it to \`apps/<app>/src/components/${folder}/\`.`;
    }
  }
  const tier = file.kind;
  if (file.slot !== 'fe.components' || tier === null || !sharedKinds.includes(tier)) return null;
  const root = (shared?.path ?? '').replace(/<[^>]+>/gu, 'probe').replace(/\/$/u, '');
  return fe.place(`${root}/package.json`).status === 'owned'
    ? `\`${tier}/\` knows no feature, and this repository has multiple apps, so one copy belongs to every app. Move it to \`packages/ui/src/${tier}/\`.`
    : null;
};

/** A file under `app/` is one of the framework's slots. */
const routeTree = ({ tree }: Judging, file: FeFile): string | null => {
  if (file.slot !== 'fe.route') return null;
  const verdict = allowsFile(tree.config.hfs, file.rel);
  if (!verdict || verdict.allowed) return null;
  return `\`app/${verdict.relative}\` is not a route file. A file under \`app/\` names which page renders at which URL; \`${verdict.relative.slice(verdict.relative.lastIndexOf('/') + 1)}\` is not a framework slot. A screen lives in \`features/pages/<Name>/\`, a domain sentence in \`components/blocks/<category>/<Name>/\`.`;
};

/** The default exports of a file with where they stand, a null name for an anonymous one. */
const defaultExports = (skeleton: Skeleton): readonly { readonly at: At; readonly name: string | null }[] => {
  const found: { at: At; name: string | null }[] = [];
  for (const item of skeleton.declarations) {
    if (item.exported === 'default' && (item.is === 'function' || item.is === 'class')) found.push({ at: item.at, name: item.name === 'default' ? null : item.name });
  }
  for (const item of skeleton.lists ?? []) if (item.as === 'default') found.push({ at: lineStart(item.at), name: item.name });
  for (const use of skeleton.uses) if (use.form === 'export') for (const item of use.names ?? []) if (item.as === 'default') found.push({ at: use.from, name: item.name });
  const { gives } = skeleton;
  if (gives) found.push({ at: gives.at, name: gives.is === 'name' && !gives.name.includes('.') ? gives.name : null });
  return found;
};

/** The names one file exports by a declaration or an export list. */
const namedExports = (skeleton: Skeleton): ReadonlySet<string> => new Set([
  ...skeleton.declarations.filter(item => item.exported === 'named' && (item.is === 'variable' || item.is === 'function')).map(item => item.name),
  ...(skeleton.lists ?? []).map(item => item.as),
  ...skeleton.uses.filter(use => use.form === 'export').flatMap(use => (use.names ?? []).filter(item => item.name !== '*').map(item => item.as)),
]);

/** A PascalCase folder exports a name of its family. */
const folderExport = (file: FeFile): string | null => {
  if (file.role !== 'entry' || file.kind === null) return null;
  const folder = file.rel.split('/').slice(-2)[0];
  if (folder === undefined || !/^[A-Z][A-Za-z0-9]*$/u.test(folder)) return null;
  const names = namedExports(file.skeleton);
  const family = (name: string): boolean => name === folder || (name.startsWith(folder) && /^[A-Z]/u.test(name.slice(folder.length)));
  if (names.size === 0 || [...names].some(family)) return null;
  return `\`index.tsx\` in folder \`${folder}\` has no direct named export belonging to the folder's family (exports: ${[...names].join(', ')}). Export \`${folder}\`, or a member like \`${folder}Root\`.`;
};

const shapeOf = (value: Value | undefined): Value | undefined => (value?.is === 'object' ? value.entries.find(entry => entry.name === 'shape')?.value : undefined);

/** `export const meta = { shape }` tells the same truth as the folder. */
const tierMarker = (judging: Judging, file: FeFile): void => {
  if (file.kind === null) return;
  for (const item of file.skeleton.declarations) {
    if (item.is !== 'variable' || item.name !== 'meta' || item.exported === undefined) continue;
    const shape = shapeOf(item.value);
    if (shape?.is === 'literal' && typeof shape.value === 'string' && shape.value !== TIER_MARKERS[file.kind]) {
      judging.report(SOURCE_FORM, file.rel, shape.at, `This file sits in \`${file.kind}/\` but declares \`meta.shape = ${shape.value}\`. Change the owner or the marker so the path and source agree.`);
    }
  }
};

const routeSlotName = (judging: Judging, file: FeFile): void => {
  const expected = inSlot(file, 'fe.route') ? ROUTE_SLOT_NAME[String(file.role)] : undefined;
  if (!expected) return;
  const basename = path.posix.basename(file.rel);
  const exports = defaultExports(file.skeleton);
  if (exports.length === 0) judging.report(SOURCE_FORM, file.rel, TOP, `\`${basename}\` has no default export. A route slot's job is to mount its component - default-export \`${expected}\`.`);
  for (const { at, name } of exports) {
    if (name !== expected) judging.report(SOURCE_FORM, file.rel, at, `\`${basename}\` default-exports \`${name ?? '(anonymous)'}\`. A route slot takes the slot's own name - \`const ${expected} = () => <Owner />\` then \`export default ${expected}\`.`);
  }
};

const sourceForm: TreeRule = {
  codes: [SOURCE_FORM], sides: ['fe'],
  judge(judging) {
    const fe = feTreeOf(judging.tree);
    for (const file of fe.sources) {
      for (const message of [surfaceFolder(file), helperFolder(file), sideOfTier(judging, fe, file), routeTree(judging, file), folderExport(file)]) {
        if (message !== null) judging.report(SOURCE_FORM, file.rel, TOP, message);
      }
      tierMarker(judging, file);
      for (const use of referencesOf(file.skeleton)) {
        if (SHAPE_FILE_SPECIFIER.test(use.specifier)) judging.report(SOURCE_FORM, file.rel, use.from, `\`${use.specifier}\` is a shape record or its sample data: the gallery alone reads \`shape.yaml\` and \`shape.json\`, so nothing of them reaches the build of the app (contexts/app/brand.md). Write the value the code needs in the code, or move a shared one to \`modules/\`.`);
      }
      routeSlotName(judging, file);
    }
  },
};

const FEATURE_TIERS = new Set(['pages', 'layouts', 'overlays']);
const COMPONENT_TIERS = new Set(['blocks', 'frames', 'composites', 'branches', 'leaves', 'providers']);
const ROOT_ENTRY = /^index\.[cm]?[jt]sx?$/iu;
const under = (roots: readonly string[], rel: string): string | null => [...roots].sort((a, b) => b.length - a.length).find(root => rel.startsWith(`${root}/`)) ?? null;

const LAYOUT_MESSAGE: Readonly<Record<string, string>> = {
  features: 'Frontend features contain only pages, layouts and overlays plus an optional root public entry.',
  hooks: 'Every authored custom hook is grouped below a domain folder under hooks; only the root public entry may sit directly under hooks.',
};

/** A file under the source root of a Next app belongs to a tier, or Next loads it by name. */
const sourceLayout: TreeRule = {
  codes: ['FE_SOURCE_LAYOUT_INVALID'], sides: ['fe'],
  judge({ tree, report }) {
    const { frontend } = tree.config;
    const sourceRoots = [...new Set(frontend.routes.map(root => path.posix.dirname(root)))];
    const pinned = frameworkPinnedRootFiles();
    const entries = new Map<string, ReadonlySet<string>>();
    const isDeclaredEntry = (root: string, relative: string): boolean => {
      const name = entryNameOfFile(relative);
      if (name === null) return false;
      let names = entries.get(root);
      if (!names) entries.set(root, names = new Set(declaredEntryNamesBeside(path.join(tree.config.root, ...root.split('/')))));
      return names.has(name);
    };
    const judge = (rel: string): string | null => {
      for (const role of ['routes', 'features', 'components', 'hooks', 'modules'] as const) {
        const root = under(frontend[role], rel);
        if (root === null) continue;
        if (role === 'routes' || role === 'modules') return null;
        const relative = rel.slice(root.length + 1);
        const first = relative.split('/')[0] ?? '';
        const isRootEntry = ROOT_ENTRY.test(relative);
        if (role === 'features') return FEATURE_TIERS.has(first) || isRootEntry ? null : LAYOUT_MESSAGE['features'] ?? null;
        if (role === 'hooks') return relative.includes('/') || isRootEntry ? null : LAYOUT_MESSAGE['hooks'] ?? null;
        if (COMPONENT_TIERS.has(first) || isRootEntry || isDeclaredEntry(root, relative)) return null;
        return first === ENTRIES_FOLDER
          ? 'A package entry beside the root barrel is src/entries/<name>.ts, one file per name, and its "./<name>" key is declared in the package.json exports map (contexts/code/fe.md); this file is not a declared entry. A second entry never hides in a tier folder.'
          : 'Frontend components contain only blocks, frames, composites, branches, leaves and providers plus an optional root public entry, and a package may add the declared entries of src/entries/.';
      }
      if (pinned.has(path.posix.basename(rel)) && sourceRoots.includes(path.posix.dirname(rel))) return null;
      return under(sourceRoots, rel) === null ? null
        : 'Production source under a Next application root must belong to app, features, components, hooks or modules, or be a framework-pinned root file Next.js loads from the source root (packages/hfs/catalog/stack/framework-pinned.yaml); configuration cannot hide an unclassified owner.';
    };
    for (const rel of feTreeOf(tree).files.keys()) {
      const message = judge(rel);
      if (message !== null) report('FE_SOURCE_LAYOUT_INVALID', rel, TOP, message);
    }
  },
};

const ROUTE_FILE = /^apps\/([^/]+)\/src\/app\/(?:.+\/)?route\.[cm]?[jt]s$/u;
const routeHandler: TreeRule = {
  codes: ['FE_ROUTE_HANDLER_FORBIDDEN'], sides: ['fe'],
  judge({ tree, report }) {
    for (const rel of tree.files.keys()) {
      const match = ROUTE_FILE.exec(rel);
      if (!match || rel === `apps/${match[1]}/src/app/health/live/route.ts`) continue;
      report('FE_ROUTE_HANDLER_FORBIDDEN', rel, TOP, `${rel} is a front-end route handler outside health/live/route.ts: the front end serves no API. Webhooks, cron, public APIs and third-party callbacks belong to be features; the browser reaches the back end through modules/api.`);
    }
  },
};

/** A finding of a judge that reads paths, manifests and folders only, placed as that judge placed it. */
const passOn = ({ report }: Judging, finding: { readonly ruleId: string; readonly path?: string; readonly line?: number; readonly column?: number; readonly message: string }): void => {
  report(finding.ruleId, finding.path ?? null, finding.line === undefined ? null : atOf(finding.line, finding.column ?? 1), finding.message);
};

const slotFileRole: TreeRule = {
  codes: ['FE_SLOT_FILE_ROLE'], sides: ['fe'],
  judge(judging) {
    const { config } = judging.tree;
    for (const finding of checkFeSlotAllows({ config, graph: { resolver: config.hfs } }).violations) passOn(judging, finding);
  },
};

const errorBoundary: TreeRule = {
  codes: ['FE_ERROR_BOUNDARY_MISSING'], sides: ['fe'],
  judge(judging) {
    for (const finding of checkRequiredFiles({ config: judging.tree.config }).violations) {
      if (finding.ruleId === 'FE_ERROR_BOUNDARY_MISSING') passOn(judging, finding);
    }
  },
};

const packageShape: TreeRule = {
  codes: ['FE_PACKAGE_SHAPE'], sides: ['fe'],
  judge(judging) {
    const { config } = judging.tree;
    const graph = { profile: judging.tree.profile, resolver: config.hfs, files: new Map(), edges: [], unit: () => null, ownerRoots: new Map(), abs: () => null };
    for (const finding of checkPackageShape({ config, graph }).violations) passOn(judging, finding);
  },
};

const grammarTiers: TreeRule = {
  codes: ['FE_GRAMMAR_TIER_DIRECTION', 'FE_GRAMMAR_TIER_STAMP'], sides: ['fe'],
  judge(judging) {
    const { config } = judging.tree;
    const matrix = (config.hfs.manifest.tiers as Record<string, Record<string, TierMatrixEntry> | undefined>)['grammar']; // reason: the tiers table of the slot manifest, read as the old judge reads it
    if (matrix === undefined) return;
    for (const finding of checkGrammarLibraries({ root: config.root, matrix }).violations) passOn(judging, finding);
  },
};

export const FE_LAYOUT_RULES: readonly TreeRule[] = [sourceForm, sourceLayout, routeHandler, slotFileRole, errorBoundary, packageShape, grammarTiers];
