import fs from 'node:fs';
import path from 'node:path';
import type { ExpressionStatement, Identifier, Node, SourceFile, Statement, TypeChecker } from 'typescript';
import type { ArchitectureConfig, TypeScriptApi } from './config.mjs';
import type { ArchitectureViolation, CheckInput } from './hfs-graph.mjs';
import type { TypeContext } from './type-context.mjs';
import { packageMoldSources, moldSources } from './mold-sources.mjs';
import { bare } from './mold-core.mjs';
import { openPackagesHfsView } from '../view.mjs';
import { fileURLToPath } from 'node:url';
import { relativePath } from './typescript.mjs';
import { sourceLocation } from '../../lib/ts-ast.mjs';

/**
 * What the front-end mold checks share: every TypeScript file of the side with where the slot manifest places it, the module
 * references of a file and the two ways a name is followed (a specifier to the slot it lands in, an identifier to its binding).
 */

/** One source file of the side with its place in the slot manifest. */
export interface FeFile {
  rel: string;
  sourceFile: SourceFile;
  checker: TypeChecker;
  slot: string | null;
  /** The folder kind of the slot (a component layer, a feature kind). */
  kind: string | null;
  role: string | null;
  tier: string | null;
  /** The owner folder of the slot instance, when a slot owns the file. */
  root: string;
  bindings: Readonly<Record<string, string | undefined>>;
}

interface Placed {
  slot?: string | null;
  kind?: string | null;
  role?: string | null;
  root?: string | null;
  status?: string;
  bindings?: Record<string, string | undefined>;
  nearest?: { slot?: string | null; matchedPrefix?: string } | null;
}

export const placeOf = (config: ArchitectureConfig, rel: string): Placed => config.hfs.classifyPath(rel) as unknown as Placed;

const RUNTIME_ROOT = fileURLToPath(new URL('../../../', import.meta.url));

/** The files of one run, placed once for all the checks that judge them. */
const placed = new WeakMap<TypeContext, FeFile[]>();

export function feFiles(config: ArchitectureConfig, context: TypeContext): FeFile[] {
  const known = placed.get(context);
  if (known) return known;
  const inPackage = packageMoldSources(config, context);
  const packages = inPackage.length === 0 ? null : openPackagesHfsView({ runtimeRoot: RUNTIME_ROOT, repoRoot: config.packageRoot as string, side: 'fe' });
  const files = [...moldSources(config, context), ...inPackage].map((source) => {
    // A root package file is placed by the view of the root packages, as its lint placed it.
    const found: Placed = source.rel.startsWith('../') && packages
      ? packages.classify(relativePath(config.packageRoot as string, path.join(config.root, source.rel))) as unknown as Placed
      : placeOf(config, source.rel);
    return {
      rel: source.rel, sourceFile: source.sourceFile, get checker() { return source.checker; }, slot: found.slot ?? null, kind: found.kind ?? null, role: found.role ?? null, tier: source.rel.startsWith('../') ? 'package' : config.hfs.tierOf(source.rel) ?? null,
      root: found.root ?? '', bindings: found.bindings ?? {},
    };
  });
  placed.set(context, files);
  return files;
}

/** The tiers a slot places product source in. */
const PRODUCT_TIERS = new Set<string | null>(['route', 'feature', 'components', 'hooks', 'foundation', 'modules', 'transport', 'package']);
export const isProductSource = (file: FeFile): boolean => PRODUCT_TIERS.has(file.tier);
export const inSlot = (file: FeFile, ...ids: readonly string[]): boolean => file.slot !== null && ids.includes(file.slot);
/** A file of a component layer of the app or of the shared UI package. */
export const isComponentFile = (file: FeFile): boolean => inSlot(file, 'fe.components', 'fe.package.ui') && file.kind !== null;
/** The path of a file below the owner folder of its slot. */
export const belowRoot = (file: FeFile): string => file.rel.slice(file.root.length + 1);

const API_LAYER = ['fe.modules.api', 'fe.transport.client', 'fe.transport.stream', 'fe.transport.outcome', 'fe.package.api', 'fe.package.api.client', 'fe.package.api.outcome'];
export const isApiLayer = (file: FeFile): boolean => inSlot(file, ...API_LAYER);

/** The finding list of one run of a check, and the one way a finding is placed. */
export function findingList(ruleId: string) {
  const violations: ArchitectureViolation[] = [];
  return {
    violations,
    report(file: FeFile, node: Node | null, message: string): void {
      violations.push({ ruleId, path: file.rel, ...(node ? sourceLocation(file.sourceFile, node) : { line: 1, column: 1 }), message });
    },
  };
}

export const walkNodes = (ts: TypeScriptApi, root: Node, visit: (node: Node) => void): void => {
  const step = (node: Node): void => { visit(node); ts.forEachChild(node, step); };
  step(root);
};

/** The leading string-literal statements of a file or function body. */
export function prologue(ts: TypeScriptApi, statements: readonly Statement[]): ExpressionStatement[] {
  const found: ExpressionStatement[] = [];
  for (const statement of statements) {
    if (!ts.isExpressionStatement(statement) || !ts.isStringLiteral(statement.expression)) break;
    found.push(statement);
  }
  return found;
}

/** The `"use client"` statement of a file, or null. */
export const clientDirective = (ts: TypeScriptApi, sourceFile: SourceFile): ExpressionStatement | null =>
  prologue(ts, sourceFile.statements).find((statement) => (statement.expression as { text?: string }).text === 'use client') ?? null;

/** One module reference. `typeOnly` is the whole statement written `import type` / `export type`; `allTypes` also every specifier typed. */
export interface Reference {
  value: string;
  node: Node;
  form: 'import' | 'export' | 'dynamic' | 'equals' | 'require';
  typeOnly: boolean;
  allTypes: boolean;
}

export function referencesOf(ts: TypeScriptApi, sourceFile: SourceFile, holder: { readonly checker: TypeChecker }): Reference[] {
  const found: Reference[] = [];
  const text = (written: Node | undefined): string | null => {
    const node = written && bare(ts, written);
    return node && (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) ? node.text : null;
  };
  const add = (node: Node, target: Node | undefined, form: Reference['form'], typeOnly = false, allTypes = typeOnly): void => {
    const value = text(target);
    if (value !== null) found.push({ value, node, form, typeOnly, allTypes });
  };
  walkNodes(ts, sourceFile, (node) => {
    if (ts.isImportDeclaration(node)) {
      const clause = node.importClause;
      const named = clause?.namedBindings && ts.isNamedImports(clause.namedBindings) ? clause.namedBindings.elements : null;
      const typeOnly = clause?.isTypeOnly === true;
      add(node, node.moduleSpecifier, 'import', typeOnly, typeOnly || Boolean(clause && !clause.name && named?.length && named.every((entry) => entry.isTypeOnly)));
    } else if (ts.isExportDeclaration(node)) {
      const named = node.exportClause && ts.isNamedExports(node.exportClause) ? node.exportClause.elements : null;
      add(node, node.moduleSpecifier, 'export', node.isTypeOnly, node.isTypeOnly || Boolean(named?.length && named.every((entry) => entry.isTypeOnly)));
    } else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) add(node, node.moduleReference.expression, 'equals', node.isTypeOnly);
    else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) add(node, node.arguments[0], 'dynamic');
    else if (ts.isCallExpression(node)) {
      const callee = bare(ts, node.expression);
      if (ts.isIdentifier(callee) && callee.text === 'require' && isGlobal(ts, sourceFile, callee, holder.checker)) add(node, node.arguments[0], 'require');
    }
  });
  return found;
}

/** Whether a name binds to nothing the file itself declares: a global of the platform. */
export function isGlobal(ts: TypeScriptApi, sourceFile: SourceFile, node: Identifier, checker: TypeChecker): boolean {
  const shorthand = ts.isShorthandPropertyAssignment(node.parent) && node.parent.name === node ? checker.getShorthandAssignmentValueSymbol(node.parent) : undefined;
  const symbol = shorthand ?? checker.getSymbolAtLocation(node);
  return !(symbol?.declarations ?? []).some((declaration) => declaration.getSourceFile() === sourceFile);
}

const SPECIFIER_CANDIDATES = ['.ts', '.tsx', '/index.ts', '/index.tsx', ''];

/**
 * The slot, kind and role a relative or `@/` specifier lands in: the file it resolves to on disk, else what the path alone says
 * (the file that would be written there). Null for a package.
 */
export function placeOfSpecifier(config: ArchitectureConfig, file: FeFile, specifier: string): Placed | null {
  let target: string;
  if (specifier.startsWith('.')) target = path.posix.join(path.posix.dirname(file.rel), specifier);
  else if (specifier.startsWith('@/') && file.bindings.app !== undefined) target = `apps/${file.bindings.app}/src/${specifier.slice(2)}`;
  else return null;
  const candidates = SPECIFIER_CANDIDATES.map((suffix) => `${target}${suffix}`);
  const isFile = (rel: string): boolean => {
    try { return fs.statSync(path.join(config.root, ...rel.split('/'))).isFile(); } catch { return false; }
  };
  const existing = [target, ...candidates].find(isFile);
  if (existing !== undefined) {
    const found = placeOf(config, existing);
    return found.slot && found.status === 'owned' ? found : null;
  }
  const owned = candidates.map((candidate) => placeOf(config, candidate)).filter((found) => found.slot && found.status === 'owned');
  return owned.find((found) => found.role) ?? owned[0] ?? null;
}

export type MoldCheck = (input: CheckInput) => { violations: ArchitectureViolation[]; coverage: { status: string; files: number } };

/** A check over every file of the side: `judge` reports into the list, the run reports how many files it read. */
export function fileCheck(ruleId: string, judge: (input: { config: ArchitectureConfig; context: TypeContext; ts: TypeScriptApi }, file: FeFile, report: (node: Node | null, message: string) => void) => void): MoldCheck {
  return ({ config, context: checked }: CheckInput) => {
    const context = checked as TypeContext;
    const list = findingList(ruleId);
    const files = feFiles(config, context);
    for (const file of files) judge({ config, context, ts: context.ts }, file, (node, message) => list.report(file, node, message));
    return { violations: list.violations, coverage: { status: 'checked', files: files.length } };
  };
}
