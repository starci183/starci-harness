// read-skeleton.mts - one file to its skeleton. The parse lives only inside the reader's call.
import type { BindingName, CallExpression, Diagnostic, EnumMember, ExportDeclaration, Expression, ImportDeclaration, Node, SourceFile, Statement } from 'typescript';
import type { TypeScriptApi } from '../architecture/config.mjs';
import { valueReader, type ValueReader } from './read-values.mjs';
import { atOf, isContractSpec, isTestName } from './skeleton.mjs';
import { readsOf } from './read-reads.mjs';
import type { At, Binding, Declaration, Listed, Skeleton, Use } from './skeleton.mjs';

/** Data files a template import can take in. Code never is: nobody wrote that graph down. */
const DATA_TAIL = /^\.(?:css|scss|sass|less|svg|png|jpe?g|gif|webp|avif|ico|woff2?|ttf|eot|ya?ml|json)$/iu;

interface Reading {
  readonly ts: TypeScriptApi;
  readonly source: SourceFile;
  readonly read: ValueReader;
  readonly word: (text: string) => string;
  readonly uses: Use[];
  readonly declarations: Declaration[];
  readonly lists: Listed[];
  readonly folders: { head: string; tail: string; at: At; from: At }[];
  readonly unproven: { kind: string; at: At }[];
  /** The namespace imports and what each is asked for; null once it is handed on whole. */
  readonly namespaces: Map<string, Set<string> | null>;
  gives?: Skeleton['gives'];
}

const TYPE_ONLY = { typeOnly: true } as const;

const exportedNames = ({ ts, read, word }: Reading, node: ExportDeclaration): Binding[] | undefined => {
  const clause = node.exportClause;
  if (!clause) return undefined;
  if (ts.isNamespaceExport(clause)) return [{ name: '*', as: word(clause.name.text), at: read.at(clause) }];
  return clause.elements.map(item => ({ name: word((item.propertyName ?? item.name).text), as: word(item.name.text), at: read.at(item), ...(item.isTypeOnly || node.isTypeOnly ? TYPE_ONLY : {}) }));
};

const importedNames = ({ ts, read, word }: Reading, node: ImportDeclaration): Binding[] | undefined => {
  const clause = node.importClause;
  if (!clause) return undefined;
  const all = clause.isTypeOnly ? TYPE_ONLY : {};
  const names: Binding[] = clause.name ? [{ name: 'default', as: word(clause.name.text), at: read.at(clause.name), ...all }] : [];
  const rest = clause.namedBindings;
  if (rest && ts.isNamespaceImport(rest)) names.push({ name: '*', as: word(rest.name.text), at: read.at(rest), ...all });
  else if (rest) for (const item of rest.elements) names.push({ name: word((item.propertyName ?? item.name).text), as: word(item.name.text), at: read.at(item), ...all, ...(item.isTypeOnly ? TYPE_ONLY : {}) });
  return names;
};

const isErased = (ts: TypeScriptApi, node: ImportDeclaration | ExportDeclaration): boolean => {
  if (ts.isExportDeclaration(node)) return node.isTypeOnly || (node.exportClause !== undefined && ts.isNamedExports(node.exportClause) && node.exportClause.elements.every(item => item.isTypeOnly));
  const clause = node.importClause;
  if (!clause) return false;
  if (clause.isTypeOnly) return true;
  return !clause.name && clause.namedBindings !== undefined && ts.isNamedImports(clause.namedBindings) && clause.namedBindings.elements.every(item => item.isTypeOnly);
};

const isDataFolder = (head: string, parts: readonly string[]): boolean => /^\.\.?\//u.test(head) && head.endsWith('/') && DATA_TAIL.test(parts.at(-1) ?? '')
  && !parts.slice(0, -1).some(part => part.split('/').includes('..'));

const readCall = ({ ts, read, word, uses, folders, unproven }: Reading, node: CallExpression, form: 'dynamic' | 'require'): void => {
  const first = node.arguments[0];
  const isCounted = node.arguments.length === 1 || (form === 'dynamic' && node.arguments.length === 2);
  const from = read.at(node);
  if (first && isCounted && ts.isStringLiteralLike(first)) uses.push({ specifier: word(first.text), form, at: read.at(first), from, runtime: true });
  else if (first && isCounted && form === 'dynamic' && ts.isTemplateExpression(first) && isDataFolder(first.head.text, first.templateSpans.map(item => item.literal.text))) {
    folders.push({ head: word(first.head.text), tail: word(first.templateSpans.at(-1)?.literal.text ?? ''), at: read.at(first), from });
  } else unproven.push({ kind: form === 'dynamic' ? 'dynamic import()' : 'dynamic require()', at: from });
};

/** A statement that names a module; true when nothing below it is left to read. */
const readModuleStatement = (reading: Reading, node: Node): boolean => {
  const { ts, read, word, uses } = reading;
  if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
    if (!node.moduleSpecifier || !ts.isStringLiteralLike(node.moduleSpecifier)) return true;
    const names = ts.isImportDeclaration(node) ? importedNames(reading, node) : exportedNames(reading, node);
    uses.push({ specifier: word(node.moduleSpecifier.text), form: ts.isImportDeclaration(node) ? 'import' : 'export', at: read.at(node.moduleSpecifier), from: read.at(node), runtime: !isErased(ts, node), ...(names ? { names } : {}) });
    return true;
  }
  if (!ts.isImportEqualsDeclaration(node) || !ts.isExternalModuleReference(node.moduleReference) || !ts.isStringLiteralLike(node.moduleReference.expression)) return false;
  const { expression } = node.moduleReference;
  uses.push({ specifier: word(expression.text), form: 'import-equals', at: read.at(expression), from: read.at(node), runtime: !node.isTypeOnly, names: [{ name: '*', as: word(node.name.text), at: read.at(node) }] });
  return true;
};

/** The members a pattern takes out of what it is given, or null when it may take any. */
const patternMembers = (ts: TypeScriptApi, name: BindingName): readonly string[] | null => {
  if (!ts.isObjectBindingPattern(name)) return null;
  const members = name.elements.map(item => {
    const key = item.propertyName ?? item.name;
    return item.dotDotDotToken || item.initializer || !(ts.isIdentifier(key) || ts.isStringLiteralLike(key)) ? null : key.text;
  });
  return members.includes(null) ? null : members as string[];
};

/** What one use of a namespace import asks it for: the name of the namespace, the members, and what is left to read. */
const namespaceAsked = ({ ts, namespaces }: Reading, node: Node): { readonly name: string; readonly members: readonly string[] } | null => {
  const asked = (left: Node | undefined, members: readonly string[] | null) => (left && members && ts.isIdentifier(left) && namespaces.has(left.text) ? { name: left.text, members } : null);
  if (ts.isPropertyAccessExpression(node)) return asked(node.expression, [node.name.text]);
  if (ts.isQualifiedName(node)) return asked(node.left, [node.right.text]);
  if (ts.isElementAccessExpression(node)) return asked(node.expression, ts.isStringLiteralLike(node.argumentExpression) ? [node.argumentExpression.text] : null);
  return ts.isVariableDeclaration(node) ? asked(node.initializer, patternMembers(ts, node.name)) : null;
};

/** What a node inside a statement names; true when nothing below it is left to read. */
const readInner = (reading: Reading, node: Node, hasOwnRequire: boolean): boolean => {
  const { ts, read, word, uses, unproven, namespaces } = reading;
  if (ts.isImportTypeNode(node)) {
    const literal = ts.isLiteralTypeNode(node.argument) && ts.isStringLiteralLike(node.argument.literal) ? node.argument.literal : null;
    const member = node.qualifier ? read.path(node.qualifier)?.split('.')[0] : undefined;
    if (literal) uses.push({ specifier: word(literal.text), form: 'import-type', at: read.at(literal), from: read.at(node), runtime: false, ...(member ? { members: [word(member)] } : {}) });
    else unproven.push({ kind: 'TypeScript import type', at: read.at(node) });
  } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) readCall(reading, node, 'dynamic');
  else if (ts.isCallExpression(node) && !hasOwnRequire && ts.isIdentifier(node.expression) && node.expression.text === 'require') readCall(reading, node, 'require');
  else if (namespaces.size > 0) {
    const asked = namespaceAsked(reading, node);
    for (const member of asked?.members ?? []) namespaces.get(asked?.name ?? '')?.add(word(member));
    if (asked) return true;
    if (ts.isIdentifier(node) && namespaces.has(node.text)) namespaces.set(node.text, null);
  }
  return false;
};

const walk = (reading: Reading, hasOwnRequire: boolean): void => {
  const { ts, source, namespaces } = reading;
  for (const statement of source.statements) {
    const rest = ts.isImportDeclaration(statement) ? statement.importClause?.namedBindings : undefined;
    if (rest && ts.isNamespaceImport(rest)) namespaces.set(rest.name.text, new Set());
  }
  let isShadowed = hasOwnRequire;
  const visit = (node: Node): void => {
    if (readModuleStatement(reading, node) || readInner(reading, node, isShadowed)) return;
    const around = isShadowed;
    if (ts.isFunctionLike(node)) isShadowed ||= node.parameters.some(item => ts.isIdentifier(item.name) && item.name.text === 'require');
    ts.forEachChild(node, visit);
    isShadowed = around;
  };
  ts.forEachChild(source, visit);
};

/** The names of a pattern with the key each is taken by; a pattern inside a pattern keeps the outer key. */
const patternNames = (ts: TypeScriptApi, name: BindingName, key: string | null): { name: string; of: string; node: Node }[] => {
  if (ts.isIdentifier(name)) return [{ name: name.text, of: key ?? name.text, node: name }];
  return name.elements.flatMap((item, index) => {
    if (ts.isOmittedExpression(item)) return [];
    const taken = item.propertyName ?? item.name;
    return patternNames(ts, item.name, key ?? (ts.isIdentifier(taken) || ts.isStringLiteralLike(taken) ? taken.text : String(index)));
  });
};

const keywordOf = (ts: TypeScriptApi, own: number): 'const' | 'let' | 'var' | 'using' => {
  const flag = own & ts.NodeFlags.BlockScoped;
  if (flag === ts.NodeFlags.Const) return 'const';
  if (flag === ts.NodeFlags.Let) return 'let';
  return flag === 0 ? 'var' : 'using';
};

type Exported = Pick<Declaration, 'exported'>;

const readVariables = ({ ts, read, word, declarations }: Reading, list: import('typescript').VariableDeclarationList, exported: Exported): void => {
  for (const item of list.declarations) {
    const shared = { is: 'variable' as const, keyword: keywordOf(ts, list.flags), ...exported, ...(item.type ? { type: read.written(item.type) } : {}), ...(item.initializer ? { value: read.value(item.initializer) } : {}) };
    if (ts.isIdentifier(item.name)) declarations.push({ ...shared, name: word(item.name.text), at: read.at(item) });
    else for (const part of patternNames(ts, item.name, null)) declarations.push({ ...shared, name: word(part.name), of: word(part.of), at: read.at(part.node) });
  }
};

const enumMembers = (read: ValueReader, list: readonly EnumMember[]): { name: string; at: At; value: string | number | null }[] => {
  let next: number | null = 0;
  return list.map(item => {
    const start = item.initializer ? read.value(item.initializer) : null;
    const literal = start?.is === 'literal' && typeof start.value !== 'boolean' ? start.value : null;
    const value: string | number | null = item.initializer ? literal : next;
    next = typeof value === 'number' ? value + 1 : null;
    return { name: read.named(item.name) ?? '', at: read.at(item), value };
  });
};

const readStatement = (reading: Reading, node: Statement): void => {
  const { ts, read, word, declarations, lists } = reading;
  const has = (token: number): boolean => ts.canHaveModifiers(node) && (ts.getModifiers(node) ?? []).some(item => item.kind === token);
  const exported: Exported = has(ts.SyntaxKind.ExportKeyword) ? { exported: has(ts.SyntaxKind.DefaultKeyword) ? 'default' : 'named' } : {};
  if (ts.isVariableStatement(node)) readVariables(reading, node.declarationList, exported);
  else if (ts.isFunctionDeclaration(node)) {
    declarations.push({ is: 'function', name: node.name ? word(node.name.text) : 'default', ...read.placed(node), ...exported, ...read.types(node.typeParameters), parameters: read.parameters(node.parameters),
      ...(node.type ? { result: read.written(node.type) } : {}), ...(node.body ? { body: true as const } : {}), ...(has(ts.SyntaxKind.AsyncKeyword) ? { async: true as const } : {}) });
  } else if (ts.isClassDeclaration(node)) declarations.push({ is: 'class', name: node.name ? word(node.name.text) : 'default', ...read.placed(node), ...exported, class: read.class(node) });
  else if (ts.isInterfaceDeclaration(node)) {
    const bases = (node.heritageClauses ?? []).flatMap(item => item.types.map(type => read.written(type)));
    declarations.push({ is: 'interface', name: word(node.name.text), ...read.placed(node), ...exported, ...read.types(node.typeParameters), ...(bases.length ? { extends: bases } : {}), members: read.members(node.members) });
  } else if (ts.isTypeAliasDeclaration(node)) declarations.push({ is: 'type', name: word(node.name.text), ...read.placed(node), ...exported, ...read.types(node.typeParameters), type: read.written(node.type) });
  else if (ts.isEnumDeclaration(node)) declarations.push({ is: 'enum', name: word(node.name.text), ...read.placed(node), ...exported, ...(has(ts.SyntaxKind.ConstKeyword) ? { const: true as const } : {}), members: enumMembers(read, node.members) });
  else if (ts.isModuleDeclaration(node)) declarations.push({ is: 'namespace', name: word(node.name.text), ...read.placed(node), ...exported });
  else if (ts.isExportDeclaration(node) && !node.moduleSpecifier) lists.push(...exportedNames(reading, node) ?? []);
  else if (ts.isExportAssignment(node)) readDefault(reading, node.expression, read.at(node));
};

const readDefault = (reading: Reading, expression: Expression, at: At): void => {
  if (reading.ts.isIdentifier(expression)) reading.lists.push({ name: reading.word(expression.text), as: 'default', at, whole: true });
  else reading.gives = { ...reading.read.value(expression), at };
};

const directivesOf = (ts: TypeScriptApi, source: SourceFile): string[] => {
  const found: string[] = [];
  for (const statement of source.statements) {
    if (!ts.isExpressionStatement(statement) || !ts.isStringLiteral(statement.expression)) break;
    found.push(statement.expression.text);
  }
  return found;
};

/** Up to here the engine copies a piece of a string instead of pointing into it. */
const CUT = 13;

const filled = <K extends string, T>(key: K, list: readonly T[]): { [P in K]?: readonly T[] } => (list.length > 0 ? { [key]: list } as { [P in K]: readonly T[] } : {});

/** The uses in the order of the text, a namespace import with what it was asked for. */
const settledUses = ({ uses, namespaces }: Reading): Use[] => uses.map(use => {
  const all = use.form === 'import' ? use.names?.find(item => item.name === '*') : undefined;
  const asked = all ? namespaces.get(all.as) : undefined;
  return asked ? { ...use, members: [...asked] } : use;
});

/** A reader for many files: equal texts are one string, and no string holds on to the text of its file. `parsed` may look at the parse before it is dropped. */
export function skeletonReader(ts: TypeScriptApi): (file: string, text: string, parsed?: (source: SourceFile) => void) => Skeleton {
  const words = new Map<string, string>();
  const word = (text: string): string => {
    const known = words.get(text);
    if (known !== undefined) return known;
    // The engine cuts a longer string out of the text it came from and keeps that text alive with it.
    const own = text.length < CUT ? text : Buffer.from(text, 'utf8').toString('utf8');
    words.set(own, own);
    return own;
  };
  const options = { languageVersion: ts.ScriptTarget.Latest, jsDocParsingMode: ts.JSDocParsingMode.ParseNone };
  return (file, text, parsed) => {
    const source = ts.createSourceFile(file, text, options, false) as SourceFile & { parseDiagnostics?: readonly Diagnostic[] };
    parsed?.(source);
    const read = valueReader(ts, source, word);
    const reading: Reading = { ts, source, read, word, uses: [], declarations: [], lists: [], folders: [], unproven: [], namespaces: new Map() };
    for (const statement of source.statements) readStatement(reading, statement);
    walk(reading, reading.declarations.some(item => item.name === 'require'));
    const known = isTestName(file) && !isContractSpec(file) ? null : new Set([...reading.declarations.map(item => item.name), ...reading.uses.flatMap(use => (use.form === 'import' || use.form === 'import-equals' ? use.names ?? [] : []).map(item => item.as))]);
    const { reads, texts } = known ? readsOf(ts, source, known, read.path) : { reads: [], texts: [] };
    const placeOfError = (start: number): At => {
      const place = source.getLineAndCharacterOfPosition(start);
      return atOf(place.line + 1, place.character + 1);
    };
    return {
      start: read.at(source.statements[0] ?? source.endOfFileToken), uses: settledUses(reading), declarations: reading.declarations, lines: source.getLineStarts().length,
      ...filled('directives', directivesOf(ts, source).map(word)), ...filled('lists', reading.lists), ...(reading.gives ? { gives: reading.gives } : {}),
      ...filled('reads', reads.map(word)), ...filled('texts', texts.map(word)), ...filled('folders', reading.folders), ...filled('unproven', reading.unproven), ...filled('references', source.referencedFiles.map(item => word(item.fileName))),
      ...filled('errors', (source.parseDiagnostics ?? []).map(item => ({ message: ts.flattenDiagnosticMessageText(item.messageText, '\n'), at: placeOfError(item.start ?? 0) }))),
      ...(ts.isExternalModule(source) ? {} : { script: true as const }),
    };
  };
}
