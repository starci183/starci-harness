// gallery-units.mts - what of a front end has to stand in a shape record (`app-gallery-missing`, contexts/media/shape/what-is-recorded.yaml): its blocks, and each page, layout and
// overlay that draws something of its own. Read from the code alone: what a file renders and what it imports.
import fs from 'node:fs';
import path from 'node:path';
import type * as TS from 'typescript';
import { loadTypescript } from '../../lib/package-at.mjs';

const posix = path.posix;
const HERE = import.meta.dirname;
/** The folders whose children are one unit each, under `fe/apps/<app>/src`. */
const TIERS = ['components/blocks', 'features/pages', 'features/layouts', 'features/overlays'] as const;
const BLOCKS = 'components/blocks';
const UNIT = new RegExp(`^(fe/apps/[^/]+/src/(?:${TIERS.join('|')})/[^/]+)(?:/|$)`, 'u');
/** The route files Next.js draws a page or its frame with. */
const ROUTE = /^fe\/apps\/[^/]+\/src\/app\/(?:.*\/)?(?:page|layout)\.tsx$/u;
/** The files Next.js draws when a page waits, fails or is not there: a failure and a wait are no shape (contexts/media/shape/no-loading-shape.yaml). */
const BOUNDARY = /^fe\/apps\/[^/]+\/src\/app\/(?:.*\/)?(?:loading|error|global-error|not-found)\.tsx$/u;
/** Elements of the document itself: they put nothing before the reader. */
const DOCUMENT = new Set(['html', 'head', 'body', 'script', 'meta', 'link', 'noscript']);
const CODE = /\.tsx?$/u;
const NOT_CODE = /\.(?:spec|test|stories)\.tsx?$|\.d\.ts$/u;

/** The unit a repository path lies in: the folder of a tier, or a route file itself; null for any other path. */
export const unitOf = (file: string): string | null => UNIT.exec(file)?.[1] ?? (ROUTE.test(file) ? file : null);

const filesUnder = (repoRoot: string, dir: string): string[] => {
  let entries: fs.Dirent[];
  try { entries = fs.readdirSync(path.join(repoRoot, ...dir.split('/')), { withFileTypes: true }); } catch { return []; }
  return entries.flatMap((entry) => {
    const at = `${dir}/${entry.name}`;
    if (entry.isDirectory()) return entry.name === 'node_modules' ? [] : filesUnder(repoRoot, at);
    return CODE.test(entry.name) && !NOT_CODE.test(entry.name) ? [at] : [];
  }).sort();
};

/** The repository path an import of the app's own code names: `@/…` from the app's `src`, or a relative one; null for a package. */
function targetOf(file: string, specifier: string): string | null {
  if (specifier.startsWith('@/')) return `${/^fe\/apps\/[^/]+\/src/u.exec(file)?.[0] ?? ''}/${specifier.slice(2)}`;
  return specifier.startsWith('.') ? posix.join(posix.dirname(file), specifier) : null;
}

/** What one file draws: whether it has an element of its own, and the other units it renders. */
interface Drawing { own: boolean; refs: Set<string>; imports: Set<string>; fails: boolean }

/**
 * Reads one file. An element is of its own unless it is of the document, is another unit (that is a ref), is declared in the same unit, or passes content on: in a layout or a route file,
 * an element that is no Grammar component and that the given content (`children`, a prop typed `ReactNode`) stands inside of; in a route file also one that stands round another unit.
 */
function drawingOf(ts: typeof TS, file: string, unit: string | null, source: string): Drawing {
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const imports = new Set<string>();
  /** The local name of an import -> the unit it comes from; `own` for the same unit. */
  const names = new Map<string, string>();
  const scripts = new Set<string>();
  const grammar = new Set<string>();
  const slots = new Set(['children']);
  const read = (node: TS.Node): void => {
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier !== undefined && ts.isStringLiteral(node.moduleSpecifier)) {
      const specifier = node.moduleSpecifier.text;
      const target = targetOf(file, specifier);
      const from = target === null ? null : unitOf(target);
      if (from !== null && from !== unit) imports.add(from);
      const clause = ts.isImportDeclaration(node) ? node.importClause : undefined;
      const bindings = clause?.namedBindings;
      const locals = [...(clause?.name === undefined ? [] : [clause.name.text]), ...(bindings !== undefined && ts.isNamedImports(bindings) ? bindings.elements.map((one) => one.name.text) : [])];
      for (const local of locals) {
        if (specifier === 'next/script') scripts.add(local);
        else if (specifier.startsWith('@starci/grammar')) grammar.add(local);
        else if (from !== null) names.set(local, from);
      }
    }
    if ((ts.isPropertySignature(node) || ts.isParameter(node)) && node.type !== undefined && /\bReactNode\b/u.test(node.type.getText(tree)) && ts.isIdentifier(node.name)) slots.add(node.name.text);
    ts.forEachChild(node, read);
  };
  read(tree);
  const isLayout = /(?:^|\/)layout\.tsx$/u.test(file) || (unit ?? '').includes('/features/layouts/');
  const isRoute = ROUTE.test(file);
  const holds = (node: TS.Node, test: (child: TS.Node) => boolean): boolean => test(node) || (ts.forEachChild(node, (child) => holds(child, test) || undefined) ?? false);
  const isSlot = (node: TS.Node): boolean => (ts.isPropertyAccessExpression(node) && slots.has(node.name.text))
    || (ts.isIdentifier(node) && slots.has(node.text) && (ts.isJsxExpression(node.parent) || ts.isCallExpression(node.parent)));
  const isUnitElement = (node: TS.Node): boolean => (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) && (names.get(node.tagName.getText(tree)) ?? unit) !== unit;
  const drawing: Drawing = { own: false, refs: new Set(), imports, fails: false };
  const passes = (tag: string, element: TS.Node): boolean => (isLayout || isRoute) && !grammar.has(tag) && (holds(element, isSlot) || (isRoute && holds(element, isUnitElement)));
  const visit = (node: TS.Node): void => {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tag = node.tagName.getText(tree);
      const from = names.get(tag);
      if (from !== undefined) { if (from !== unit) drawing.refs.add(from); }
      else if (!DOCUMENT.has(tag) && !scripts.has(tag) && !/(?:^|\.)Fragment$/u.test(tag) && !declared.has(tag) && !passes(tag, ts.isJsxOpeningElement(node) ? node.parent : node)) drawing.own = true;
    }
    if (ts.isCallExpression(node) && node.expression.getText(tree) === 'notFound') drawing.fails = true;
    ts.forEachChild(node, visit);
  };
  const declared = new Set<string>();
  for (const statement of tree.statements) {
    if (ts.isVariableStatement(statement)) for (const one of statement.declarationList.declarations) declared.add(one.name.getText(tree));
    if (ts.isFunctionDeclaration(statement) && statement.name !== undefined) declared.add(statement.name.text);
  }
  visit(tree);
  return drawing;
}

/**
 * The units of the front end that no record names and that have to be in one. `named`: what the records name in `source` and `with`.
 *
 * A unit with no element of its own that renders nothing draws nothing: it is not asked for. One with no element of its own that renders one other unit is one thing with it: it is not asked
 * for itself, and a record that names it records that unit. A unit only the boundary files (and a route that only calls `notFound()`) draw is not asked for.
 */
export function unrecorded(repoRoot: string, named: ReadonlySet<string>): string[] {
  const apps = fs.existsSync(path.join(repoRoot, 'fe', 'apps')) ? fs.readdirSync(path.join(repoRoot, 'fe', 'apps')).sort() : [];
  const ts = loadTypescript(repoRoot, HERE) as typeof TS | null;
  const units = new Map<string, Drawing>();
  const importers = new Map<string, Set<string>>();
  for (const app of apps) {
    for (const file of filesUnder(repoRoot, `fe/apps/${app}/src`)) {
      const unit = unitOf(file);
      const drawn = ts === null ? { own: true, refs: new Set<string>(), imports: new Set<string>(), fails: false } : drawingOf(ts, file, unit, fs.readFileSync(path.join(repoRoot, ...file.split('/')), 'utf8'));
      for (const target of drawn.imports) importers.set(target, (importers.get(target) ?? new Set()).add(unit ?? file));
      if (unit === null) continue;
      const whole = units.get(unit) ?? { own: false, refs: new Set<string>(), imports: new Set<string>(), fails: false };
      whole.own ||= drawn.own;
      whole.fails ||= drawn.fails;
      for (const ref of drawn.refs) whole.refs.add(ref);
      units.set(unit, whole);
    }
  }
  const isBlock = (unit: string): boolean => unit.includes(`/${BLOCKS}/`);
  const drawsMemo = new Map<string, boolean>();
  /** The units `unit` renders that draw something. */
  const refsOf = (unit: string): string[] => [...(units.get(unit)?.refs ?? [])].filter((ref) => draws(ref));
  function draws(unit: string): boolean {
    const known = drawsMemo.get(unit);
    if (known !== undefined) return known;
    drawsMemo.set(unit, false);
    const is = isBlock(unit) || units.get(unit)?.own === true || refsOf(unit).length > 0;
    drawsMemo.set(unit, is);
    return is;
  }
  const only = (unit: string): string | null => {
    const refs = refsOf(unit);
    return !isBlock(unit) && units.get(unit)?.own !== true && refs.length === 1 ? refs[0] as string : null;
  };
  const held = new Set<string>();
  /** A boundary file, a route that only calls `notFound()`, or what only those draw. */
  const heldBy = (file: string): boolean => BOUNDARY.test(file) || held.has(file) || (ROUTE.test(file) && units.get(file)?.fails === true && !draws(file));
  for (let size = -1; size !== held.size;) {
    size = held.size;
    for (const [unit, from] of importers) if (units.has(unit) && !isBlock(unit) && [...from].every(heldBy)) held.add(unit);
  }
  const recorded = new Set([...named].map((one) => unitOf(one) ?? one));
  for (const unit of recorded) {
    const one = only(unit);
    if (one !== null) recorded.add(one);
  }
  return [...units.keys()].filter((unit) => !recorded.has(unit) && !held.has(unit) && draws(unit) && only(unit) === null).sort();
}
