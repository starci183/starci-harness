// read-values.mts - the types, values, members and classes of a skeleton, read from the syntax of one file.
import type { ClassLikeDeclaration, Expression, HasDecorators, Node, NodeArray, ParameterDeclaration, PropertyName, SourceFile, TypeNode, TypeParameterDeclaration } from 'typescript';
import type { TypeScriptApi } from '../architecture/config.mjs';
import { atOf } from './skeleton.mjs';
import type { Access, At, Class, Decorator, Entry, Member, Parameter, Value, Written } from './skeleton.mjs';

/** Reads the parts of one file. */
export interface ValueReader {
  at(node: Node): At;
  placed(node: Node): { at: At; nameAt?: At };
  written(node: TypeNode): Written;
  value(node: Expression): Value;
  parameters(list: readonly ParameterDeclaration[]): Parameter[];
  members(list: readonly Node[]): Member[];
  class(node: ClassLikeDeclaration): Class;
  types(list: NodeArray<TypeParameterDeclaration> | undefined): { types: string[] } | undefined;
  /** A dotted name as written, or null for anything else. */
  path(node: Node): string | null;
  /** The text of an identifier, a string or a number used as a name; null for a computed one. */
  named(name: PropertyName | undefined): string | null;
}

/** A longer string is kept up to here: rules ask names, codes and keys. */
const LONG = 400;

/** `word` hands back one string for equal texts, cut loose from the text of the file. */
export function valueReader(ts: TypeScriptApi, source: SourceFile, word: (text: string) => string): ValueReader {
  const kind = ts.SyntaxKind;
  const at = (node: Node): At => {
    const place = source.getLineAndCharacterOfPosition(node.getStart(source, false));
    return atOf(place.line + 1, place.character + 1);
  };
  const syntax = (node: Node): string => kind[node.kind] as string;

  const path = (node: Node): string | null => {
    if (ts.isIdentifier(node) || ts.isPrivateIdentifier(node)) return word(node.text);
    if (node.kind === kind.ThisKeyword) return 'this';
    if (node.kind === kind.SuperKeyword) return 'super';
    if (ts.isPropertyAccessExpression(node)) return joined(node.expression, node.name.text);
    return ts.isQualifiedName(node) ? joined(node.left, node.right.text) : null;
  };
  const joined = (left: Node, right: string): string | null => {
    const before = path(left);
    return before === null ? null : word(`${before}.${right}`);
  };

  const named = (name: PropertyName | undefined): string | null => {
    if (!name) return null;
    if (ts.isIdentifier(name) || ts.isPrivateIdentifier(name) || ts.isStringLiteralLike(name) || ts.isNumericLiteral(name)) return word(name.text);
    return ts.isComputedPropertyName(name) && ts.isStringLiteralLike(name.expression) ? word(name.expression.text) : null;
  };

  const types = (list: NodeArray<TypeParameterDeclaration> | undefined) => (list?.length ? { types: list.map(item => word(item.name.text)) } : undefined);
  const args = (list: readonly TypeNode[] | undefined) => (list?.length ? { args: list.map(written) } : undefined);

  function written(node: TypeNode): Written {
    if (ts.isParenthesizedTypeNode(node)) return written(node.type);
    if (ts.isTypeReferenceNode(node)) return { is: 'name', name: path(node.typeName) ?? '', ...args(node.typeArguments) };
    if (ts.isExpressionWithTypeArguments(node)) return { is: 'name', name: path(node.expression) ?? '', ...args(node.typeArguments) };
    if (ts.isUnionTypeNode(node)) return { is: 'union', parts: node.types.map(written) };
    if (ts.isIntersectionTypeNode(node)) return { is: 'intersection', parts: node.types.map(written) };
    if (ts.isArrayTypeNode(node)) return { is: 'array', of: written(node.elementType) };
    if (ts.isTypeOperatorNode(node) && node.operator === kind.ReadonlyKeyword) {
      const of = written(node.type);
      return of.is === 'array' || of.is === 'tuple' ? { ...of, readonly: true } : of;
    }
    if (ts.isTupleTypeNode(node)) return { is: 'tuple', parts: node.elements.map(tuplePart) };
    if (ts.isTypeLiteralNode(node)) return { is: 'object', members: members(node.members) };
    if (ts.isFunctionTypeNode(node) || ts.isConstructorTypeNode(node)) return { is: 'function', parameters: parameters(node.parameters), result: written(node.type) };
    if (ts.isTypeQueryNode(node)) return { is: 'typeof', name: path(node.exprName) ?? '' };
    if (ts.isImportTypeNode(node)) return { is: 'import', specifier: importedText(node.argument), name: node.qualifier ? path(node.qualifier) ?? '' : '', ...args(node.typeArguments) };
    if (ts.isLiteralTypeNode(node)) {
      const literal = literalOf(node.literal);
      return literal === undefined ? { is: 'basic', name: 'string' } : { is: 'literal', value: literal };
    }
    if (node.kind === kind.ThisType) return { is: 'basic', name: 'this' };
    const keyword = ts.tokenToString(node.kind);
    return keyword ? { is: 'basic', name: keyword } : { is: 'other', syntax: syntax(node), parts: typesIn(node) };
  }
  const tuplePart = (item: TypeNode): Written => written(ts.isNamedTupleMember(item) || ts.isOptionalTypeNode(item) || ts.isRestTypeNode(item) ? item.type : item);
  const importedText = (node: TypeNode): string => (ts.isLiteralTypeNode(node) && ts.isStringLiteralLike(node.literal) ? word(node.literal.text) : '');
  const typesIn = (node: Node): Written[] => {
    const parts: Written[] = [];
    const inner = (child: Node): void => { if (ts.isTypeNode(child)) parts.push(written(child)); else ts.forEachChild(child, inner); };
    ts.forEachChild(node, inner);
    return parts;
  };

  function literalOf(node: Node): string | number | boolean | null | undefined {
    if (ts.isStringLiteralLike(node)) return word(node.text.slice(0, LONG));
    if (ts.isNumericLiteral(node)) return Number(node.text);
    if (node.kind === kind.TrueKeyword) return true;
    if (node.kind === kind.FalseKeyword) return false;
    if (node.kind === kind.NullKeyword) return null;
    return ts.isPrefixUnaryExpression(node) && node.operator === kind.MinusToken && ts.isNumericLiteral(node.operand) ? -Number(node.operand.text) : undefined;
  }

  const entry = (node: Node): Entry | null => {
    if (ts.isPropertyAssignment(node)) return { name: named(node.name), at: at(node), value: value(node.initializer) };
    if (ts.isShorthandPropertyAssignment(node)) return { name: word(node.name.text), at: at(node), value: { is: 'name', name: word(node.name.text), at: at(node) } };
    return ts.isMethodDeclaration(node) || ts.isAccessor(node) ? { name: named(node.name), at: at(node), value: functionValue(node, node.body) } : null;
  };

  /** What a body gives when `return` is all it does. */
  const onlyReturn = (body: Node | undefined): Expression | undefined => {
    if (!body) return undefined;
    if (!ts.isBlock(body)) return body as Expression;
    const only = body.statements.length === 1 ? body.statements[0] : undefined;
    return only && ts.isReturnStatement(only) ? only.expression : undefined;
  };
  const functionValue = (node: Node & { readonly parameters: NodeArray<ParameterDeclaration>; readonly type?: TypeNode | undefined }, body: Node | undefined): Value => {
    const gives = onlyReturn(body);
    return { is: 'function', at: at(node), parameters: parameters(node.parameters), ...(node.type ? { result: written(node.type) } : {}), ...(gives ? { gives: value(gives) } : {}) };
  };

  function value(node: Expression): Value {
    if (ts.isParenthesizedExpression(node)) return value(node.expression);
    if (ts.isNonNullExpression(node) || ts.isSatisfiesExpression(node) || ts.isAsExpression(node)) return { ...value(node.expression), cast: true };
    const literal = literalOf(node);
    if (literal !== undefined) return { is: 'literal', value: literal, at: at(node) };
    const name = path(node);
    if (name !== null) return { is: 'name', name, at: at(node) };
    if (ts.isCallExpression(node) || ts.isNewExpression(node)) return {
      is: ts.isCallExpression(node) ? 'call' : 'new', at: at(node), of: value(node.expression), args: (node.arguments ?? []).map(value),
      ...(node.typeArguments ? { types: node.typeArguments.map(written) } : {}),
    };
    if (ts.isObjectLiteralExpression(node)) {
      const spreads = node.properties.flatMap(item => (ts.isSpreadAssignment(item) ? [value(item.expression)] : []));
      return { is: 'object', at: at(node), entries: node.properties.flatMap(item => entry(item) ?? []), ...(spreads.length ? { spreads } : {}) };
    }
    if (ts.isArrayLiteralExpression(node)) return { is: 'array', at: at(node), items: node.elements.map(value) };
    if (ts.isSpreadElement(node)) return { is: 'spread', at: at(node), of: value(node.expression) };
    if (ts.isAwaitExpression(node)) return { is: 'await', at: at(node), of: value(node.expression) };
    if (ts.isArrowFunction(node) || ts.isFunctionExpression(node)) return functionValue(node, node.body);
    if (ts.isClassExpression(node)) return { is: 'class', at: at(node), class: classShape(node) };
    if (ts.isPropertyAccessExpression(node)) return { is: 'member', at: at(node), of: value(node.expression), name: word(node.name.text) };
    return { is: 'other', at: at(node), syntax: syntax(node) };
  }

  const decorators = (node: Node): { decorators: Decorator[] } | undefined => {
    const list = ts.canHaveDecorators(node) ? ts.getDecorators(node as HasDecorators) : undefined;
    if (!list?.length) return undefined;
    return { decorators: list.map(item => {
      const call = ts.isCallExpression(item.expression) ? item.expression : null;
      return { name: path(call?.expression ?? item.expression) ?? '', at: at(item), ...(call ? { args: call.arguments.map(value) } : {}) };
    }) };
  };

  const marks = (node: Node) => {
    const own = new Set((ts.canHaveModifiers(node) ? ts.getModifiers(node) ?? [] : []).map(item => item.kind));
    const access: Access | null = own.has(kind.PrivateKeyword) ? 'private' : own.has(kind.ProtectedKeyword) ? 'protected' : own.has(kind.PublicKeyword) ? 'public' : null;
    return {
      ...(access === null ? {} : { access }), ...(own.has(kind.StaticKeyword) ? { static: true as const } : {}), ...(own.has(kind.ReadonlyKeyword) ? { readonly: true as const } : {}),
      ...(own.has(kind.AbstractKeyword) ? { abstract: true as const } : {}), ...(own.has(kind.OverrideKeyword) ? { override: true as const } : {}),
    };
  };

  /** Where a node starts, and where its name does when that is another place. */
  const placed = (node: Node): { at: At; nameAt?: At } => {
    const { name } = node as { readonly name?: Node };
    const first = at(node);
    const own = name ? at(name) : first;
    return own === first ? { at: first } : { at: first, nameAt: own };
  };

  const parameters = (list: readonly ParameterDeclaration[]): Parameter[] => list.map(item => ({
    name: ts.isIdentifier(item.name) ? word(item.name.text) : null, ...placed(item), ...(item.type ? { type: written(item.type) } : {}),
    ...(item.questionToken ? { optional: true as const } : {}), ...(item.initializer ? { value: value(item.initializer) } : {}), ...decorators(item), ...marks(item),
  }));

  const formOf = (node: Node): Member['form'] => {
    if (ts.isMethodDeclaration(node) || ts.isMethodSignature(node)) return 'method';
    if (ts.isGetAccessor(node)) return 'getter';
    if (ts.isSetAccessor(node)) return 'setter';
    if (ts.isConstructorDeclaration(node)) return 'constructor';
    return ts.isConstructSignatureDeclaration(node) ? 'construct' : 'call';
  };
  /** What the `return` at the end of a body gives, whatever stands before it. */
  const lastReturn = (body: Node | undefined): Expression | undefined => {
    const last = body && ts.isBlock(body) ? body.statements.at(-1) : undefined;
    return last && ts.isReturnStatement(last) ? last.expression : undefined;
  };
  /** `static register()` of a module declares what it imports, provides and exports by what it returns. */
  const moduleMember = (node: Node): Member | null => {
    const found = member(node);
    const gives = found?.static && ts.isMethodDeclaration(node) ? lastReturn(node.body) : undefined;
    return found && gives ? { ...found, gives: value(gives) } : found;
  };
  const member = (node: Node): Member | null => {
    const shared = { ...placed(node), ...decorators(node), ...marks(node) };
    if (ts.isPropertyDeclaration(node) || ts.isPropertySignature(node)) {
      const start = ts.isPropertyDeclaration(node) ? node.initializer : undefined;
      return { name: named(node.name), form: 'property', ...shared, ...(node.type ? { type: written(node.type) } : {}), ...(start ? { value: value(start) } : {}), ...(node.questionToken ? { optional: true as const } : {}) };
    }
    if (ts.isIndexSignatureDeclaration(node)) return { name: null, form: 'index', ...shared, type: written(node.type), parameters: parameters(node.parameters) };
    if (!ts.isFunctionLike(node)) return null;
    const form = formOf(node);
    const { body, questionToken } = node as { body?: Node; questionToken?: Node };
    return { name: form === 'constructor' ? 'constructor' : named(node.name as PropertyName | undefined), form, ...shared, parameters: parameters(node.parameters as NodeArray<ParameterDeclaration>),
      ...(node.type ? { type: written(node.type) } : {}), ...(body ? { body: true as const } : {}), ...(questionToken ? { optional: true as const } : {}) };
  };
  const members = (list: readonly Node[]): Member[] => list.flatMap(item => member(item) ?? []);

  const classShape = (node: ClassLikeDeclaration): Class => {
    const heritage = (token: number) => (node.heritageClauses ?? []).filter(item => item.token === token).flatMap(item => [...item.types]);
    const base = heritage(kind.ExtendsKeyword)[0];
    const promised = heritage(kind.ImplementsKeyword);
    const signs = decorators(node);
    const isModule = signs?.decorators.some(item => item.name === 'Module') ?? false;
    return { name: node.name ? word(node.name.text) : null, at: at(node), ...('abstract' in marks(node) ? { abstract: true as const } : {}), ...types(node.typeParameters),
      ...(base ? { extends: { value: value(base.expression), ...args(base.typeArguments) } } : {}), ...(promised.length ? { implements: promised.map(written) } : {}),
      ...signs, members: isModule ? node.members.flatMap(item => moduleMember(item) ?? []) : members(node.members) };
  };

  return { at, placed, written, value, parameters, members, class: classShape, types, path, named };
}
