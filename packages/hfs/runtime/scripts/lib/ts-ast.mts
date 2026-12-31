// ts-ast.mts — the small reads the hfs checks share over TypeScript's own AST: a node's name or
// literal text, a node's 1-based position, a named property's initializer text. `ts` is the caller's
// already-resolved compiler (see package-at.mts loadTypescript); nothing here resolves a package.
import type { Expression, Node, SourceFile } from 'typescript';

/** The TypeScript compiler module a caller resolved (see package-at.mts loadTypescript). */
export type TypeScript = typeof import('typescript');

/** Whether any bit of `mask` (a ts flag or an OR of flags) is set in `flags` (absent flags read as none): an explicit comparison of the masked value. */
export const hasAnyFlag = (flags: number | undefined, mask: number): boolean => ((flags ?? 0) & mask) !== 0;

/** Text of a string-literal-like node or an enabled identifier/numeric name; null for other expressions. */
export function nameText(ts: TypeScript, node: Node | undefined | null, { identifiers = true, numbers = false }: { identifiers?: boolean; numbers?: boolean } = {}): string | null {
  if (!node) return null;
  if (ts.isStringLiteralLike(node) || (identifiers && ts.isIdentifier(node)) || (numbers && ts.isNumericLiteral(node))) return node.text;
  return null;
}

/** The text of a string-literal-like `node` (a string literal or a no-substitution template), or null. */
export const literalText = (ts: TypeScript, node: Node | undefined | null): string | null => (node && ts.isStringLiteralLike(node) ? node.text : null);

/** The 1-based {line, column} of `node` in `sourceFile`. */
export const sourceLocation = (sourceFile: SourceFile, node: Node): { line: number; column: number } => {
  const position = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
  return { line: position.line + 1, column: position.character + 1 };
};

/**
 * The `.text` of `key`'s property initializer in `text` (parsed as `file`): a property assignment
 * inside an object literal, or — `declaration: true` — a class property declaration. `kind` is
 * 'string' (a string-literal-like initializer) or 'identifier'. The last match wins; null when none.
 */
export function propertyText(ts: TypeScript, text: string, { file = 'source.ts', key, declaration = false, kind = 'string' }: { file?: string; key?: string; declaration?: boolean; kind?: 'string' | 'identifier' } = {}): string | null {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  let value: string | null = null;
  const visit = (node: Node): void => {
    const prop = declaration
      ? (ts.isPropertyDeclaration(node) ? node : undefined)
      : (ts.isPropertyAssignment(node) ? node : undefined);
    if (prop?.name && ts.isIdentifier(prop.name) && prop.name.text === key && prop.initializer) {
      const initializer = prop.initializer;
      if (kind === 'identifier' ? ts.isIdentifier(initializer) : ts.isStringLiteralLike(initializer)) value = (initializer as import('typescript').Identifier | import('typescript').StringLiteralLike).text;
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return value;
}

/** Initializers of every identifier-named variable, grouped in traversal order across the source's scopes. */
export function variableInitializerGroups(ts: TypeScript, source: SourceFile): Map<string, Expression[]> {
  const groups = new Map<string, Expression[]>();
  const collect = (node: Node): void => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
      const initializers = groups.get(node.name.text) ?? [];
      initializers.push(node.initializer);
      groups.set(node.name.text, initializers);
    }
    ts.forEachChild(node, collect);
  };
  collect(source);
  return groups;
}
