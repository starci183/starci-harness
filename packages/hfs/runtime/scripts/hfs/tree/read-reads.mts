// read-reads.mts - what the code of a file reads: names with what is asked of them, and strings. A declaration is no read of what it declares.
import type { BindingName, Expression, Node, SourceFile, VariableDeclaration } from 'typescript';
import type { TypeScriptApi } from '../architecture/config.mjs';

/** Files and tables whose objects are the list of what exists, not a use of it. */
const COPY_FILE = /(?:\.messages|\.catalog)\.[cm]?[jt]s$/u;
const TABLE_NAME = /(?:ERROR_KINDS|ERROR_MESSAGES|ERROR_CODES|ErrorCodes|errorKinds|errorMessages)$/u;
/** A constant that declares a queue or an error code by its string. */
export const QUEUE_NAME = /(?:^|_)QUEUE(?:_NAME)?$/u;
export const ERROR_NAME = /(?:^|_)ERROR_CODE$/u;
/** A string longer than this, or with a blank in it, names nothing. */
const LONG = 120;

const unwrapped = (ts: TypeScriptApi, node: Expression): Expression => (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isNonNullExpression(node) ? unwrapped(ts, node.expression) : node);

const declaresOnly = (ts: TypeScriptApi, isCopyFile: boolean, node: VariableDeclaration): boolean => {
  const value = node.initializer ? unwrapped(ts, node.initializer) : undefined;
  if (!value) return false;
  const name = ts.isIdentifier(node.name) ? node.name.text : '';
  return ts.isObjectLiteralExpression(value) ? isCopyFile || TABLE_NAME.test(name) : ts.isStringLiteralLike(value) && (QUEUE_NAME.test(name) || ERROR_NAME.test(name));
};

/** `known`: the names the file imports or declares at its top. A name a function declares anew is taken for them, which can only count a read too many. */
export function readsOf(ts: TypeScriptApi, source: SourceFile, known: ReadonlySet<string>, path: (node: Node) => string | null): { readonly reads: readonly string[]; readonly texts: readonly string[] } {
  const reads = new Set<string>();
  const texts = new Set<string>();
  const isCopyFile = COPY_FILE.test(source.fileName);

  const name = (written: string): void => { if (known.has(written.split('.', 1)[0] ?? '')) reads.add(written); };
  /** The defaults and computed keys of a pattern; the names it binds are declared, not read. */
  const pattern = (node: BindingName): void => {
    if (ts.isIdentifier(node)) return;
    for (const item of node.elements) {
      if (ts.isOmittedExpression(item)) continue;
      if (item.propertyName && ts.isComputedPropertyName(item.propertyName)) visit(item.propertyName);
      pattern(item.name);
      if (item.initializer) visit(item.initializer);
    }
  };
  /** What a chain asks for, or null when it starts at no name. */
  const chain = (node: Node): string | null => {
    if (!ts.isElementAccessExpression(node)) return path(node);
    const before = path(node.expression);
    const key = unwrapped(ts, node.argumentExpression);
    return before !== null && (ts.isStringLiteralLike(key) || ts.isNumericLiteral(key)) ? `${before}.${key.text}` : null;
  };
  /** The parts of a node that are no name of what it declares. */
  const inside = (node: Node): void => {
    const own = (node as { name?: Node }).name;
    ts.forEachChild(node, (child) => { if (child !== own || ts.isComputedPropertyName(child)) visit(child); });
  };
  function visit(node: Node): void {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node) || ts.isEnumDeclaration(node) || ts.isTypeNode(node) || ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node)) return;
    if (ts.isStringLiteralLike(node)) {
      if (node.text.length <= LONG && !/\s/u.test(node.text)) texts.add(node.text);
      return;
    }
    if (ts.isIdentifier(node)) { name(node.text); return; }
    if (ts.isShorthandPropertyAssignment(node)) { name(node.name.text); return; }
    if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
      const asked = chain(node);
      if (asked === null) { visit(node.expression); if (ts.isElementAccessExpression(node)) visit(node.argumentExpression); } else name(asked);
      return;
    }
    if (ts.isVariableDeclaration(node) || ts.isParameter(node)) {
      if (ts.isVariableDeclaration(node) && declaresOnly(ts, isCopyFile, node)) return;
      if (ts.isParameter(node)) for (const sign of ts.getDecorators(node) ?? []) visit(sign);
      pattern(node.name);
      if (node.initializer) visit(node.initializer);
      return;
    }
    inside(node);
  }
  for (const statement of source.statements) visit(statement);
  return { reads: [...reads], texts: [...texts] };
}
