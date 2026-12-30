import { allowsFile } from '../allows.mjs';
import type { Expression, Node, SourceFile } from 'typescript';
import type { ArchitectureConfig, TypeScriptApi } from './config.mjs';
import { bare } from './mold-core.mjs';
import { belowRoot, fileCheck, inSlot, isComponentFile, placeOf, referencesOf, type FeFile } from './mold-fe.mjs';

/**
 * `fe-source-form` `fe-file-mold` (FE_SOURCE_FORM), the mold of a front-end component, surface and route file: what a surface folder holds,
 * what never lives in the component tree, which side a layer sits on, what the route tree holds, the names a folder and a
 * route slot fix, and that no code imports a shape record or its data.
 */
export const FE_FILE_MOLD_RULE_IDS = ['FE_SOURCE_FORM'];

/** Folders whose contents are not component code, whatever they are nested inside. */
const NON_COMPONENT_FOLDERS = new Set(['constants', 'utils', 'types', 'hooks']);

/** The component a route slot file default-exports takes the slot's own name. */
const ROUTE_SLOT_NAME: Readonly<Record<string, string | undefined>> = {
  page: 'Page', layout: 'Layout', template: 'Template', loading: 'Loading', error: 'ErrorBoundary', 'global-error': 'GlobalError', 'not-found': 'NotFound',
};

const TIER_MARKERS: Readonly<Record<string, string | undefined>> = {
  blocks: 'block', branches: 'branch', composites: 'composite', frames: 'frame', layouts: 'layout', leaves: 'leaf', overlays: 'overlay', pages: 'page',
};

/** A page, layout or overlay folder holds its entry, drawing and styles directly and nothing else. */
function surfaceFolder(file: FeFile): string | null {
  if (file.slot !== 'fe.feature') return null;
  const below = belowRoot(file).split('/');
  const overlay = file.kind === 'overlays';
  if (overlay && below.length < 2) return null;
  const name = overlay ? below[0] : file.bindings.name;
  const rest = overlay ? below.slice(1).join('/') : below.join('/');
  if (!rest.includes('/') && file.role !== null) return null;
  return `\`${file.kind}/${name}/\` contains \`${rest}\` - a surface folder holds \`component.tsx\`, \`index.tsx\`, and an optional \`classNames.ts\`. A component of its own goes to \`blocks/<category>/\`, a fetch to \`hooks/\`, a pure helper to \`modules/utils/\`, a shape to \`modules/types/\`.`;
}

function helperFolder(file: FeFile): string | null {
  if (!isComponentFile(file)) return null;
  const dirs = belowRoot(file).split('/').slice(0, -1);
  // A package owner sits at the package root, so its `src/<layer>/<name>` prefix is not part of the owner.
  const inside = file.slot === 'fe.package.ui' ? dirs.slice(3) : dirs;
  const folder = inside.find((name) => NON_COMPONENT_FOLDERS.has(name));
  return folder ? `\`${folder}/\` under a component owner - this is not component code. A fetch is a \`hooks/\`, a pure function a \`modules/utils/\`, a shape a \`modules/types/\`, copy or a config map a \`resources/\`.` : null;
}

/** The folder sitting where a component layer is expected but is not one (`components/shells/`), or null. */
function unknownLayer(config: ArchitectureConfig, file: FeFile): string | null {
  const found = placeOf(config, file.rel);
  if (found.status === 'no-slot' && found.nearest?.slot === 'fe.components') {
    const prefix = found.nearest.matchedPrefix ?? '';
    return file.rel.startsWith(`${prefix}/`) ? file.rel.slice(prefix.length + 1).split('/')[0] ?? null : null;
  }
  if (file.slot !== 'fe.package.ui' || file.kind !== null) return null;
  const [folder, layer, ...rest] = belowRoot(file).split('/');
  return folder === 'src' && rest.length > 0 ? layer ?? null : null;
}

/** With two or more apps the shared package stops below the block, and an app holds no layer the declared package owns. */
function sideOfTier(config: ArchitectureConfig, file: FeFile): string | null {
  if (config.apps.length < 2) return null;
  const shared = config.hfs.slot('fe.package.ui');
  const sharedKinds: readonly string[] = shared?.kinds ?? [];
  const folder = unknownLayer(config, file);
  if (file.slot === 'fe.package.ui' && folder !== null) {
    const featureTiers = [...(config.hfs.slot('fe.components')?.layers ?? []), ...(config.hfs.slot('fe.feature')?.kinds ?? [])];
    if (featureTiers.includes(folder) && !sharedKinds.includes(folder)) {
      return `\`${folder}/\` knows a feature, so it belongs to the app that owns that feature, not to the shared package. Move it to \`apps/<app>/src/components/${folder}/\`.`;
    }
  }
  const tier = file.kind;
  if (file.slot !== 'fe.components' || tier === null || !sharedKinds.includes(tier)) return null;
  const root = (shared?.path ?? '').replace(/<[^>]+>/g, 'probe').replace(/\/$/, '');
  return (config.hfs.classifyPath(`${root}/package.json`) as { status?: string }).status === 'owned'
    ? `\`${tier}/\` knows no feature, and this repository has multiple apps, so one copy belongs to every app. Move it to \`packages/ui/src/${tier}/\`.`
    : null;
}

/** A file under `app/` is one of the framework's slots. */
function routeTree(config: ArchitectureConfig, file: FeFile): string | null {
  if (file.slot !== 'fe.route') return null;
  const verdict = allowsFile(config.hfs, file.rel);
  if (!verdict || verdict.allowed) return null;
  return `\`app/${verdict.relative}\` is not a route file. A file under \`app/\` names which page renders at which URL; \`${verdict.relative.slice(verdict.relative.lastIndexOf('/') + 1)}\` is not a framework slot. A screen lives in \`features/pages/<Name>/\`, a domain sentence in \`components/blocks/<category>/<Name>/\`.`;
}

const hasModifier = (ts: TypeScriptApi, node: Node, kind: number): boolean =>
  ts.canHaveModifiers(node) && (ts.getModifiers(node) ?? []).some((modifier) => modifier.kind === kind);

/** The default exports of a file as `[node, name]`, a null name for an anonymous one. */
function defaultExports(ts: TypeScriptApi, sourceFile: SourceFile): [Node, string | null][] {
  const found: [Node, string | null][] = [];
  for (const statement of sourceFile.statements) {
    if (ts.isExportAssignment(statement) && !statement.isExportEquals) {
      const value = bare(ts, statement.expression);
      found.push([statement, ts.isIdentifier(value) ? value.text : null]);
    } else if ((ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement)) && hasModifier(ts, statement, ts.SyntaxKind.DefaultKeyword)) {
      found.push([statement, statement.name?.text ?? null]);
    } else if (ts.isExportDeclaration(statement) && statement.exportClause && ts.isNamedExports(statement.exportClause)) {
      for (const element of statement.exportClause.elements) {
        // A quoted `"default"` was no default export to the canon.
        if (ts.isIdentifier(element.name) && element.name.text === 'default') found.push([statement, (element.propertyName ?? element.name).text]);
      }
    }
  }
  return found;
}

/** The names one file exports by a declaration or an export list. */
function namedExports(ts: TypeScriptApi, sourceFile: SourceFile): Set<string> {
  const names = new Set<string>();
  for (const statement of sourceFile.statements) {
    const exported = hasModifier(ts, statement, ts.SyntaxKind.ExportKeyword) && !hasModifier(ts, statement, ts.SyntaxKind.DefaultKeyword);
    if (exported && ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) if (ts.isIdentifier(declaration.name)) names.add(declaration.name.text);
    }
    if (exported && ts.isFunctionDeclaration(statement) && statement.name) names.add(statement.name.text);
    if (ts.isExportDeclaration(statement) && statement.exportClause && ts.isNamedExports(statement.exportClause)) {
      for (const element of statement.exportClause.elements) if (ts.isIdentifier(element.name)) names.add(element.name.text);
    }
  }
  return names;
}

/** A PascalCase folder exports a name of its family. */
function folderExport(ts: TypeScriptApi, file: FeFile): string | null {
  if (file.role !== 'entry' || file.kind === null) return null;
  const folder = file.rel.split('/').slice(-2)[0];
  if (folder === undefined || !/^[A-Z][A-Za-z0-9]*$/.test(folder)) return null;
  const names = namedExports(ts, file.sourceFile);
  const family = (name: string): boolean => name === folder || (name.startsWith(folder) && /^[A-Z]/.test(name.slice(folder.length)));
  if (names.size === 0 || [...names].some(family)) return null;
  return `\`index.tsx\` in folder \`${folder}\` has no direct named export belonging to the folder's family (exports: ${[...names].join(', ')}). Export \`${folder}\`, or a member like \`${folder}Root\`.`;
}

/** `export const meta = { shape }` tells the same truth as the folder. */
function tierMarker(ts: TypeScriptApi, file: FeFile, report: (node: Node | null, message: string) => void): void {
  if (file.kind === null || !file.sourceFile.text.includes('meta')) return;
  for (const statement of file.sourceFile.statements) {
    if (!ts.isVariableStatement(statement) || !hasModifier(ts, statement, ts.SyntaxKind.ExportKeyword)) continue;
    for (const declaration of statement.declarationList.declarations) {
      if (!ts.isIdentifier(declaration.name) || declaration.name.text !== 'meta') continue;
      let init: Expression | undefined = declaration.initializer;
      while (init && (ts.isAsExpression(init) || ts.isSatisfiesExpression(init) || ts.isParenthesizedExpression(init))) init = init.expression;
      if (!init || !ts.isObjectLiteralExpression(init)) continue;
      const property = init.properties.find((entry) => ts.isPropertyAssignment(entry) && (ts.isIdentifier(entry.name) || ts.isStringLiteral(entry.name)) && entry.name.text === 'shape');
      if (!property || !ts.isPropertyAssignment(property)) continue;
      const value = bare(ts, property.initializer);
      const shape = ts.isStringLiteral(value) ? value.text : null;
      if (shape !== null && shape !== TIER_MARKERS[file.kind]) {
        report(property.initializer, `This file sits in \`${file.kind}/\` but declares \`meta.shape = ${shape}\`. Change the owner or the marker so the path and source agree.`);
      }
    }
  }
}

/** A specifier that names a shape record or its data (contexts/media/shape/record.yaml), whatever way it is written. */
const SHAPE_FILE_SPECIFIER = /(?:^|\/)shape\.(?:json|yaml)(?:\?.*)?$/u;

const mold = (judge: Parameters<typeof fileCheck>[1]) => fileCheck(FE_FILE_MOLD_RULE_IDS[0] as string, judge);
const said = (report: (node: Node | null, message: string) => void, message: string | null): void => { if (message !== null) report(null, message); };

export const checkFeSurfaceFolder = mold((_, file, report) => said(report, surfaceFolder(file)));
export const checkFeHelperFolder = mold((_, file, report) => said(report, helperFolder(file)));
export const checkFeTierSide = mold(({ config }, file, report) => said(report, sideOfTier(config, file)));
export const checkFeRouteTree = mold(({ config }, file, report) => said(report, routeTree(config, file)));
export const checkFeFolderExport = mold(({ ts }, file, report) => said(report, folderExport(ts, file)));
export const checkFeTierMarker = mold(({ ts }, file, report) => tierMarker(ts, file, report));
export const checkFeShapeImport = mold(({ ts }, file, report) => {
  for (const { value, node } of referencesOf(ts, file.sourceFile, file)) {
    if (SHAPE_FILE_SPECIFIER.test(value)) report(node, `\`${value}\` is a shape record or its sample data: the gallery alone reads \`shape.yaml\` and \`shape.json\`, so nothing of them reaches the build of the app (contexts/media/shape/record.yaml). Write the value the code needs in the code, or move a shared one to \`modules/\`.`);
  }
});
export const checkFeRouteSlotName = mold(({ ts }, file, report) => {
  const expected = inSlot(file, 'fe.route') ? ROUTE_SLOT_NAME[String(file.role)] : undefined;
  if (!expected) return;
  const basename = file.rel.slice(file.rel.lastIndexOf('/') + 1);
  const exports = defaultExports(ts, file.sourceFile);
  if (exports.length === 0) report(null, `\`${basename}\` has no default export. A route slot's job is to mount its component - default-export \`${expected}\`.`);
  for (const [node, name] of exports) {
    if (name === expected) continue;
    report(node, `\`${basename}\` default-exports \`${name ?? '(anonymous)'}\`. A route slot takes the slot's own name - \`const ${expected} = () => <Owner />\` then \`export default ${expected}\`.`);
  }
});
