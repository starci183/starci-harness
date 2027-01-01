// fe-layout.mts - where a front-end file may lie and what its folder and its route slot fix: the folders of surfaces, components and
// routes, the files a slot holds, shared packages and the grammar ladder.
import path from 'node:path';
import { checkGrammarLibraries, type TierMatrixEntry } from '../../../architecture/component-tiers.mjs';
import { checkFeSlotAllows } from '../../../architecture/fe-slot-allows.mjs';
import { declaredEntryNamesBeside, ENTRIES_FOLDER, entryNameOfFile } from '../../../architecture/package-entries.mjs';
import { checkPackageShape } from '../../../architecture/package-shape.mjs';
import type { Judging, TreeRule } from '../../rule.mjs';
import { atOf, type At, type Skeleton, type Value } from '../../skeleton.mjs';
import { belowRoot, feTreeOf, inSlot, lineStart, referencesOf, TOP, type FeFile, type FeTree } from './fe-kit.mjs';

const SOURCE_FORM = 'FE_SOURCE_FORM';
const SHAPE_IMPORT = 'FE_SHAPE_IMPORT';

/** Folders whose contents are not component code. In an app the slot of the folder refuses them; the shared package's slot names no files, so they are refused here. */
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

const packageHelperFolder = (file: FeFile): string | null => {
  if (file.slot !== 'fe.package.ui' || file.kind === null) return null;
  // A package owner sits at the package root, so its `src/<layer>/<name>` prefix is not part of the owner.
  const folder = belowRoot(file).split('/').slice(3, -1).find(name => NON_COMPONENT_FOLDERS.has(name));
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

/** Whether a file of this component's folder uses something of its app, a type included: a package cannot reach it, so the component stays in the app. */
const usesItsApp = (fe: FeTree, file: FeFile): boolean => fe.sources
  .filter(other => other.root === file.root && other.slot === file.slot)
  .some(other => other.skeleton.uses.some(({ specifier }) => specifier.startsWith('@/')
    || (specifier.startsWith('.') && !`${path.posix.join(path.posix.dirname(other.rel), specifier)}/`.startsWith(`${file.root}/`))));

/**
 * With two or more apps the shared package stops below the block, and a component that uses nothing of its app lies in that package. One that
 * uses a type, a hook or a module of its app stays there, in the layer it is.
 */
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
  if (fe.place(`${root}/package.json`).status !== 'owned' || usesItsApp(fe, file)) return null;
  const home = config.frontend.components.find(folder => folder.startsWith('packages/')) ?? 'packages/<family>-ui/src';
  return `This component uses nothing of its app, and the repository has more than one app, so one copy serves them all. Move it to \`${home}/${tier}/\`.`;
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

/** The default export is a function of the file: declared in place, or named by `export default`. */
const hasLocalDefault = (skeleton: Skeleton): boolean => {
  if (skeleton.declarations.some(item => item.is === 'function' && item.exported === 'default')) return true;
  const listed = (skeleton.lists ?? []).find(item => item.as === 'default');
  const declared = listed && skeleton.declarations.find(item => item.name === listed.name);
  return declared !== undefined && (declared.is === 'function' || (declared.is === 'variable' && declared.value?.is === 'function'));
};

const routeSlotName = (judging: Judging, file: FeFile): void => {
  const expected = inSlot(file, 'fe.route') ? ROUTE_SLOT_NAME[String(file.role)] : undefined;
  if (!expected) return;
  const basename = path.posix.basename(file.rel);
  const exports = defaultExports(file.skeleton);
  if (exports.length === 0) judging.report(SOURCE_FORM, file.rel, TOP, `\`${basename}\` has no default export. A route slot's job is to mount its component - default-export \`${expected}\`.`);
  const form = `\`const ${expected} = () => <Owner />\` then \`export default ${expected}\``;
  for (const { at, name } of exports) {
    if (name !== expected) judging.report(SOURCE_FORM, file.rel, at, `\`${basename}\` default-exports \`${name ?? '(anonymous)'}\`. A route slot takes the slot's own name - ${form}.`);
    else if (file.role === 'page' && !hasLocalDefault(file.skeleton)) judging.report(SOURCE_FORM, file.rel, at, `\`${basename}\` passes \`${expected}\` on from elsewhere. A page default-exports one function of its own file - ${form}.`);
  }
};

const sourceForm: TreeRule = {
  codes: [SOURCE_FORM, SHAPE_IMPORT], sides: ['fe'],
  judge(judging) {
    const fe = feTreeOf(judging.tree);
    for (const file of fe.sources) {
      for (const message of [packageHelperFolder(file), sideOfTier(judging, fe, file), folderExport(file)]) {
        if (message !== null) judging.report(SOURCE_FORM, file.rel, TOP, message);
      }
      tierMarker(judging, file);
      for (const use of referencesOf(file.skeleton)) {
        if (SHAPE_FILE_SPECIFIER.test(use.specifier)) judging.report(SHAPE_IMPORT, file.rel, use.from, `\`${use.specifier}\` is a shape record or its sample data: the gallery alone reads \`shape.yaml\` and \`shape.json\`, so nothing of them reaches the build of the app (contexts/app/brand.md). Write the value the code needs in the code, or move a shared one to \`modules/\`.`);
      }
      routeSlotName(judging, file);
    }
  },
};

const COMPONENT_TIERS = new Set(['blocks', 'frames', 'composites', 'branches', 'leaves', 'providers']);
const ROOT_ENTRY = /^index\.[cm]?[jt]sx?$/iu;

/**
 * What lies under the `src/` of a shared component package: a tier folder, the root entry or a declared entry. The slot of the package
 * owns every file below it and names none, so this is a fact of the package's shape; in an app the slot manifest refuses the same.
 */
const packageSources = ({ tree, report }: Judging): void => {
  for (const root of tree.config.frontend.components.filter(folder => !folder.startsWith('apps/'))) {
    const entries = new Set(declaredEntryNamesBeside(path.join(tree.config.root, ...root.split('/'))));
    for (const rel of tree.sources.keys()) {
      if (!rel.startsWith(`${root}/`)) continue;
      const relative = rel.slice(root.length + 1);
      const first = relative.split('/')[0] ?? '';
      const entry = entryNameOfFile(relative);
      if (COMPONENT_TIERS.has(first) || ROOT_ENTRY.test(relative) || (entry !== null && entries.has(entry))) continue;
      report('FE_PACKAGE_SHAPE', rel, TOP, first === ENTRIES_FOLDER
        ? 'A package entry beside the root barrel is src/entries/<name>.ts, one file per name, and its "./<name>" key is declared in the package.json exports map (contexts/code/fe.md); this file is not a declared entry. A second entry never hides in a tier folder.'
        : 'Frontend components contain only blocks, frames, composites, branches, leaves and providers plus an optional root public entry, and a package may add the declared entries of src/entries/.');
    }
  }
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

const packageShape: TreeRule = {
  codes: ['FE_PACKAGE_SHAPE'], sides: ['fe'],
  judge(judging) {
    const { config } = judging.tree;
    const graph = { profile: judging.tree.profile, resolver: config.hfs, files: new Map(), edges: [], unit: () => null, ownerRoots: new Map(), abs: () => null };
    for (const finding of checkPackageShape({ config, graph }).violations) passOn(judging, finding);
    packageSources(judging);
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

export const FE_LAYOUT_RULES: readonly TreeRule[] = [sourceForm, slotFileRole, packageShape, grammarTiers];
