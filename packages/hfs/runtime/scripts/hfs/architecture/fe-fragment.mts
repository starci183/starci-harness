import type { Identifier, Node, SourceFile, Statement } from 'typescript';
import type { TypeScriptApi } from './config.mjs';

/**
 * The Fragment region of one file (`<Fragment reason="...">` of the Grammar): the molds that judge looks and libraries report
 * nothing about a node inside it, a top-level value only it reaches, or an import whose every use is there. A use is read by
 * name, so a shadowed name counts as a use outside and the code stays judged.
 */
const GRAMMAR_ENTRIES = new Set(['@starci/grammar', '@starci/grammar/common', '@starci/grammar/core', '@starci/grammar/offset-pop']);

type Range = readonly [number, number];
const rangeOf = (sourceFile: SourceFile, node: Node): Range => [node.getStart(sourceFile), node.getEnd()];
const within = (range: Range, ranges: readonly Range[]): boolean => ranges.some(([start, end]) => range[0] >= start && range[1] <= end);

/** The local names of the Grammar's `Fragment`, and of a Grammar namespace import. */
function grammarNames(ts: TypeScriptApi, sourceFile: SourceFile): { elements: Set<string>; namespaces: Set<string> } {
  const elements = new Set<string>();
  const namespaces = new Set<string>();
  for (const statement of sourceFile.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier) || !GRAMMAR_ENTRIES.has(statement.moduleSpecifier.text)) continue;
    const bindings = statement.importClause?.namedBindings;
    if (bindings && ts.isNamespaceImport(bindings)) namespaces.add(bindings.name.text);
    else for (const element of bindings?.elements ?? []) if ((element.propertyName ?? element.name).text === 'Fragment') elements.add(element.name.text);
  }
  return { elements, namespaces };
}

/** The names a top-level statement declares and no other file reads: what may be a helper of the region. */
function privateNames(ts: TypeScriptApi, statement: Statement): string[] {
  if (ts.canHaveModifiers(statement) && ts.getModifiers(statement)?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword)) return [];
  if (ts.isFunctionDeclaration(statement)) return statement.name ? [statement.name.text] : [];
  if (!ts.isVariableStatement(statement)) return [];
  return statement.declarationList.declarations.flatMap((declaration) => (ts.isIdentifier(declaration.name) && declaration.initializer ? [declaration.name.text] : []));
}

/** True for an identifier that reads a binding of its name. */
function isUse(ts: TypeScriptApi, node: Identifier): boolean {
  const parent = node.parent;
  if ((ts.isPropertyAccessExpression(parent) || ts.isPropertyAssignment(parent) || ts.isJsxAttribute(parent)) && parent.name === node) return false;
  if (ts.isImportSpecifier(parent) || ts.isImportClause(parent) || ts.isNamespaceImport(parent)) return false;
  return !((ts.isVariableDeclaration(parent) || ts.isFunctionDeclaration(parent)) && parent.name === node);
}

export interface FragmentRegions {
  /** True for a node inside a region or a helper only a region reaches. */
  holds(node: Node): boolean;
  /** True for an import every binding of which is used, and only there. */
  holdsImport(node: Node): boolean;
}

const NONE: FragmentRegions = { holds: () => false, holdsImport: () => false };

export function fragmentRegions(ts: TypeScriptApi, sourceFile: SourceFile): FragmentRegions {
  if (!sourceFile.text.includes('Fragment')) return NONE;
  const { elements, namespaces } = grammarNames(ts, sourceFile);
  const regions: Range[] = [];
  const uses = new Map<string, Range[]>();
  const visit = (node: Node): void => {
    if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tag = ts.isJsxElement(node) ? node.openingElement.tagName : node.tagName;
      const fragment = ts.isIdentifier(tag) ? elements.has(tag.text)
        : ts.isPropertyAccessExpression(tag) && ts.isIdentifier(tag.expression) && namespaces.has(tag.expression.text) && tag.name.text === 'Fragment';
      if (fragment) regions.push(rangeOf(sourceFile, node));
    }
    if (ts.isIdentifier(node) && isUse(ts, node)) uses.set(node.text, [...(uses.get(node.text) ?? []), rangeOf(sourceFile, node)]);
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  if (regions.length === 0) return NONE;
  // The greatest set of helpers each of whose uses is in a region or in a helper of the set.
  let helpers = sourceFile.statements.flatMap((statement) => privateNames(ts, statement).map((name) => ({ name, range: rangeOf(sourceFile, statement) })));
  for (let changed = true; changed;) {
    const ranges = [...regions, ...helpers.map((helper) => helper.range)];
    const kept = helpers.filter((helper) => {
      const outside = (uses.get(helper.name) ?? []).filter((use) => !within(use, [helper.range]));
      return outside.length > 0 && outside.every((use) => within(use, ranges));
    });
    changed = kept.length !== helpers.length;
    helpers = kept;
  }
  const held = [...regions, ...helpers.map((helper) => helper.range)];
  return {
    holds: (node) => within(rangeOf(sourceFile, node), held),
    holdsImport(node) {
      if (!ts.isImportDeclaration(node) || !node.importClause) return false;
      const { name, namedBindings } = node.importClause;
      const bound = [name, ...(!namedBindings ? [] : ts.isNamespaceImport(namedBindings) ? [namedBindings.name] : namedBindings.elements.map((element) => element.name))];
      return bound.every((local) => local === undefined || ((uses.get(local.text)?.length ?? 0) > 0 && uses.get(local.text)!.every((use) => within(use, held))));
    },
  };
}
