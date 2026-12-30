import type { Declaration, Expression, Node, SourceFile, Symbol as TsSymbol, TypeChecker } from 'typescript';
import { allowsFile } from '../allows.mjs';
import type { ArchitectureConfig, TypeScriptApi } from './config.mjs';
import { bare } from './mold-core.mjs';
import { relativePath } from './typescript.mjs';
import { canonical } from './config.mjs';
import { belowRoot, fileCheck, inSlot, placeOf, referencesOf, type FeFile } from './mold-fe.mjs';

/**
 * `fe-hooks-are-hooks` `fe-hooks-mold` (FE_HOOKS_ARE_HOOKS), the mold of a file in `hooks/`: the names its family or domain gives it and what a
 * hook or shared file exports, an exported hook proven by the hook it calls. Across files the rule is `hooks-are-hooks`.
 */
export const FE_HOOKS_MOLD_RULE_IDS = ['FE_HOOKS_ARE_HOOKS'];

const FAMILY_SLOTS = ['fe.hooks.swr', 'fe.hooks.rhf', 'fe.hooks.zustand', 'fe.hooks.socketio', 'fe.hooks.effects', 'fe.hooks.reuseables'];
const SERVER_ONLY = new Set(['server-only', 'next/headers']);
const isHookName = (name: string): boolean => /^use[A-Z0-9]/.test(name);
const isSwrKeyName = (name: string): boolean => /^[A-Z][A-Z0-9_]*_SWR_KEY$/.test(name);
const HOOK_FILE = /^use[A-Z0-9]\w*\.ts$/;
const SERVER_READER = /^(?!use[A-Z0-9])[a-z][A-Za-z0-9]*\.server\.ts$/;

const REACT_HOOKS = new Set(['use', 'useState', 'useReducer', 'useEffect', 'useLayoutEffect', 'useInsertionEffect', 'useRef', 'useImperativeHandle', 'useMemo', 'useCallback', 'useContext', 'useDebugValue', 'useDeferredValue', 'useTransition', 'useId', 'useSyncExternalStore', 'useActionState', 'useOptimistic']);
const SWR_DEFAULTS = new Set(['swr', 'swr/immutable', 'swr/infinite', 'swr/mutation', 'swr/subscription']);
const LIBRARY_HOOKS = new Map<string, readonly string[]>([
  ['next-intl', ['useTranslations', 'useLocale', 'useFormatter', 'useNow', 'useTimeZone', 'useMessages']],
  ['next/navigation', ['useRouter', 'usePathname', 'useSearchParams', 'useParams', 'useSelectedLayoutSegment', 'useSelectedLayoutSegments']],
  ['next-themes', ['useTheme']],
  ['react-hook-form', ['useForm', 'useFormContext', 'useWatch', 'useController', 'useFieldArray', 'useFormState']],
  ['zustand', ['useStore']],
  ['zustand/react/shallow', ['useShallow']],
]);
const REDUX_HOOKS = new Set(['useSelector', 'useDispatch', 'useStore']);

/** Whether `name` of the module `source` is a hook of a library of the stack; SWR's request hooks are its default exports. */
const libraryHook = (source: string, name: string): boolean => {
  if (source === 'react') return REACT_HOOKS.has(name);
  if (source === 'react-redux') return REDUX_HOOKS.has(name);
  if (name === 'default') return SWR_DEFAULTS.has(source);
  return (source === 'swr' && name === 'useSWRConfig') || Boolean(LIBRARY_HOOKS.get(source)?.includes(name));
};
const isLibrary = (source: string): boolean => source === 'react' || source === 'react-redux' || SWR_DEFAULTS.has(source) || LIBRARY_HOOKS.has(source);

/** What an expression holds of a library: the whole module (`name` null) or one of its names. */
interface Held { source: string; name: string | null }

/** Follows the bindings of one file to say whether a call is a hook call: a library's, an app hook's or a module hook's. */
class Proof {
  private readonly ts: TypeScriptApi;
  private readonly checker: TypeChecker;
  private readonly config: ArchitectureConfig;
  private readonly app: string | undefined;
  private readonly own: SourceFile;

  constructor(ts: TypeScriptApi, checker: TypeChecker, config: ArchitectureConfig, app: string | undefined, own: SourceFile) {
    this.own = own;
    this.ts = ts;
    this.checker = checker;
    this.config = config;
    this.app = app;
  }

  private symbolAt(node: Node): TsSymbol | undefined {
    return this.checker.getSymbolAtLocation(node);
  }

  /** The library binding an import declares, when it imports one. */
  private imported(declaration: Declaration): Held | null {
    const { ts } = this;
    let statement: Node = declaration;
    while (!ts.isImportDeclaration(statement) && !ts.isExportDeclaration(statement) && statement.parent) statement = statement.parent;
    if (!ts.isImportDeclaration(statement) && !ts.isExportDeclaration(statement)) return null;
    const specifier = statement.moduleSpecifier;
    if (!specifier || !ts.isStringLiteral(specifier) || !isLibrary(specifier.text)) return null;
    const source = specifier.text;
    if (ts.isImportDeclaration(statement) && statement.importClause?.isTypeOnly) return null;
    if (ts.isImportSpecifier(declaration) || ts.isExportSpecifier(declaration)) return declaration.isTypeOnly ? null : { source, name: (declaration.propertyName ?? declaration.name).text };
    if (ts.isNamespaceImport(declaration)) return { source, name: null };
    if (!ts.isImportClause(declaration)) return null;
    if (source === 'react') return { source, name: null };
    if (source === 'next-themes') return null;
    return { source, name: SWR_DEFAULTS.has(source) ? 'default' : null };
  }

  private held(input: Expression, seen: Set<Declaration>): Held | null {
    const { ts } = this;
    let node = input;
    while (ts.isAsExpression(node) || ts.isNonNullExpression(node) || ts.isParenthesizedExpression(node) || ts.isSatisfiesExpression(node)) node = node.expression;
    if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
      const object = this.held(node.expression, seen);
      if (!object || object.name !== null) return null;
      const name = ts.isPropertyAccessExpression(node) ? node.name.text : ts.isStringLiteralLike(node.argumentExpression) ? node.argumentExpression.text : null;
      return name === null ? null : { source: object.source, name };
    }
    if (!ts.isIdentifier(node)) return null;
    const declaration = this.symbolAt(node)?.declarations?.[0];
    if (!declaration || seen.has(declaration)) return null;
    const imported = this.imported(declaration);
    if (imported) return imported;
    seen.add(declaration);
    if (ts.isVariableDeclaration(declaration) && this.isConst(declaration) && declaration.initializer) return this.held(declaration.initializer, seen);
    if (ts.isBindingElement(declaration) && ts.isObjectBindingPattern(declaration.parent)) {
      const pattern = declaration.parent.parent;
      if (!ts.isVariableDeclaration(pattern) || !this.isConst(pattern) || !pattern.initializer) return null;
      const object = this.held(pattern.initializer, seen);
      const key = declaration.propertyName ?? declaration.name;
      return object && object.name === null && (ts.isIdentifier(key) || ts.isStringLiteral(key)) ? { source: object.source, name: key.text } : null;
    }
    return null;
  }

  private isConst(declaration: Node): boolean {
    return (declaration.parent.flags & this.ts.NodeFlags.Const) !== 0;
  }

  /** The declaration an alias chain ends in, null where one link is a type-only or ambiguous binding. */
  private target(start: TsSymbol): { symbol: TsSymbol; declaration: Declaration } | null {
    const { ts } = this;
    let symbol = start;
    const seen = new Set<TsSymbol>();
    while ((symbol.flags & ts.SymbolFlags.Alias) !== 0) {
      if (seen.has(symbol)) return null;
      seen.add(symbol);
      const alias = symbol.declarations?.[0];
      if (!alias || (ts.isImportSpecifier(alias) && (alias.isTypeOnly || alias.parent.parent.isTypeOnly)) || (ts.isExportSpecifier(alias) && (alias.isTypeOnly || alias.parent.parent.isTypeOnly))) return null;
      const library = this.imported(alias);
      if (library) return { symbol, declaration: alias };
      const next = this.checker.getImmediateAliasedSymbol(symbol);
      if (!next) return null;
      symbol = next;
    }
    const declarations = symbol.declarations ?? [];
    return declarations.length === 1 && declarations[0] ? { symbol, declaration: declarations[0] } : null;
  }

  private placed(source: SourceFile) {
    const rel = relativePath(this.config.root, canonical(source.fileName));
    return { rel, found: placeOf(this.config, rel) };
  }

  calls(expression: Expression, seen: Set<Declaration> = new Set()): boolean {
    const { ts } = this;
    const library = this.held(expression, new Set());
    if (library) return library.name !== null && libraryHook(library.source, library.name);
    // A member of anything but a library is no hook, a namespace of the app's own hooks included.
    let name: Node = bare(ts, expression);
    while (ts.isAsExpression(name) || ts.isNonNullExpression(name) || ts.isSatisfiesExpression(name)) name = bare(ts, name.expression);
    if (!ts.isIdentifier(name)) return false;
    const symbol = this.symbolAt(name);
    const end = symbol && this.target(symbol);
    if (!end) return false;
    const { declaration } = end;
    const direct = this.imported(declaration);
    if (direct) return direct.name !== null && libraryHook(direct.source, direct.name);
    if (seen.has(declaration)) return false;
    seen.add(declaration);
    const source = declaration.getSourceFile();
    // A value the judged file declares itself proves nothing: a use* name alone does not make a hook.
    if (source === this.own || source.isDeclarationFile || source.fileName.includes('/node_modules/')) return false;
    if (ts.isVariableDeclaration(declaration) && declaration.initializer && this.isConst(declaration)) {
      const init = declaration.initializer;
      if (ts.isIdentifier(init) && this.calls(init, seen)) return true;
      // The typed factory of react-redux: `useSelector.withTypes<State>()`.
      if (ts.isCallExpression(init) && init.arguments.length === 0 && ts.isPropertyAccessExpression(init.expression) && init.expression.name.text === 'withTypes') {
        const factory = this.held(init.expression.expression, new Set());
        if (factory?.source === 'react-redux' && factory.name !== null && REDUX_HOOKS.has(factory.name)) return true;
      }
    }
    const { rel, found } = this.placed(source);
    const hookValue = ts.isFunctionDeclaration(declaration) || ts.isVariableDeclaration(declaration);
    if (hookValue && /(?:^|\/)hooks\//.test(rel) && isHookName(end.symbol.name) && found.slot?.startsWith('fe.hooks') && found.bindings?.app === this.app) return true;
    // A module's `hooks` file proves through the hooks its own body calls.
    if (!found.slot?.startsWith('fe.modules.') || found.role !== 'hooks' || this.app === undefined || found.bindings?.app !== this.app || allowsFile(this.config.hfs, rel)?.allowed !== true) return false;
    if (ts.isVariableDeclaration(declaration) && !this.isConst(declaration)) return false;
    return this.bodyCalls(declaration, seen);
  }

  /** Whether the function a declaration names calls a hook itself, outside every nested function. */
  bodyCalls(declaration: Node, seen: Set<Declaration> = new Set(), aliases: Set<Node> = new Set()): boolean {
    const { ts } = this;
    let fn: Node | undefined = declaration;
    if (ts.isVariableDeclaration(declaration)) {
      let init: Expression | undefined = declaration.initializer;
      while (init && (ts.isAsExpression(init) || ts.isNonNullExpression(init) || ts.isParenthesizedExpression(init) || ts.isSatisfiesExpression(init))) init = init.expression;
      if (init && ts.isIdentifier(init)) {
        const next = this.symbolAt(init)?.declarations?.[0];
        // `const a = b; const b = a` names no function.
        return next !== undefined && !aliases.has(next) && this.bodyCalls(next, seen, aliases.add(declaration));
      }
      fn = init && (ts.isArrowFunction(init) || ts.isFunctionExpression(init)) ? init : undefined;
    }
    const body = fn && ts.isFunctionLike(fn) ? (fn as { body?: Node }).body : undefined;
    if (!body) return false;
    let found = false;
    const visit = (node: Node): void => {
      if (found || (node !== body && ts.isFunctionLike(node))) return;
      if (ts.isCallExpression(node) && this.calls(node.expression, new Set(seen))) { found = true; return; }
      ts.forEachChild(node, visit);
    };
    visit(body);
    return found;
  }
}

/** One name a file exports: the export statement, the name, the declaration behind it (null for a re-export). */
interface Entry { node: Node; name: string; local: () => Node | null; isDefault: boolean }

function entriesOf(ts: TypeScriptApi, file: FeFile): Entry[] {
  const entries: Entry[] = [];
  const has = (node: Node, kind: number): boolean => ts.canHaveModifiers(node) && (ts.getModifiers(node) ?? []).some((modifier) => modifier.kind === kind);
  for (const statement of file.sourceFile.statements) {
    if (ts.isExportAssignment(statement)) entries.push({ node: statement, name: 'default', local: () => null, isDefault: true });
    else if (ts.isExportDeclaration(statement)) {
      if (statement.isTypeOnly) continue;
      const clause = statement.exportClause;
      if (!clause) entries.push({ node: statement, name: '*', local: () => null, isDefault: false });
      else if (ts.isNamespaceExport(clause)) entries.push({ node: statement, name: clause.name.text, local: () => null, isDefault: false });
      else for (const element of clause.elements) {
        if (element.isTypeOnly) continue;
        const local = () => (statement.moduleSpecifier ? null : file.checker.getExportSpecifierLocalTargetSymbol(element)?.declarations?.[0] ?? null);
        entries.push({ node: statement, name: element.name.text, local, isDefault: element.name.text === 'default' });
      }
    } else if (has(statement, ts.SyntaxKind.ExportKeyword)) {
      const isDefault = has(statement, ts.SyntaxKind.DefaultKeyword);
      // A default function or class is known by the name it declares, as the canon named it.
      if (isDefault) entries.push({ node: statement, name: (ts.isFunctionDeclaration(statement) && statement.name?.text) || 'default', local: () => statement, isDefault });
      else if (ts.isFunctionDeclaration(statement) && statement.name) entries.push({ node: statement, name: statement.name.text, local: () => statement, isDefault });
      else if (ts.isVariableStatement(statement)) {
        for (const declaration of statement.declarationList.declarations) if (ts.isIdentifier(declaration.name)) entries.push({ node: statement, name: declaration.name.text, local: () => declaration, isDefault });
      }
    }
  }
  return entries;
}

/** How a file sits in `hooks/`: what is wrong with its name, and whether its exports are judged as a hook's or a shared file's. */
function placement(config: ArchitectureConfig, file: FeFile): { stray: string | null; hookFile: boolean; sharedFile: boolean; serverReader: boolean } | null {
  const base = file.rel.slice(file.rel.lastIndexOf('/') + 1);
  const none = { hookFile: false, sharedFile: false, serverReader: false };
  if (inSlot(file, ...FAMILY_SLOTS)) {
    const verdict = allowsFile(config.hfs, file.rel);
    if (verdict !== null && !verdict.allowed) {
      const subscription = /\/api\/(?:sse|graphql)\/subscriptions\//.test(file.rel);
      const names = (verdict.allows ?? []).join('`, `');
      return { ...none, stray: subscription
        ? `\`${base}\` is not a file \`${file.slot}\` names in a subscriptions folder. A stream or GraphQL subscription hook is \`useSubscribe<X>Swr.ts\`, one hook per file, exporting at most its \`SUBSCRIBE_<X>_SWR_KEY\`.`
        : `\`${base}\` is not a file \`${file.slot}\` names. This family holds \`${names}\`.` };
    }
    return { ...none, stray: null, hookFile: !file.role && HOOK_FILE.test(base) };
  }
  if (!inSlot(file, 'fe.hooks')) return null;
  if (file.rel === file.root) return { ...none, stray: 'A file directly in `hooks/`. Hooks live in a family folder or in `hooks/<domain>/use<Name>.ts`.' };
  const inDomain = file.rel === `${file.root}/${base}`;
  const sharedFile = inDomain && file.role === 'shared';
  const hookFile = HOOK_FILE.test(base);
  const serverReader = SERVER_READER.test(belowRoot(file));
  const stray = !hookFile && !sharedFile && !(inDomain && file.role === 'entry') && !serverReader
    ? `\`${base}\` is in \`hooks/\` but is not a React hook. Hooks are \`use<Name>.ts\`; the domain's non-hook helpers go in \`<domain>.shared.ts\`; a guest read for a page's head or preview image goes in \`<name>.server.ts\`.`
    : null;
  return { stray, hookFile, sharedFile, serverReader };
}

export const checkFeHooksMold = fileCheck(FE_HOOKS_MOLD_RULE_IDS[0] as string, ({ ts, config }, file, report) => {
  // A file no slot names under a hooks domain is not a hook either.
  const near = file.slot === null ? placeOf(config, file.rel) : null;
  const judged = near?.status === 'no-slot' && near.nearest?.slot === 'fe.hooks' ? { stray: 'This file is in `hooks/` but is not a React hook. Hooks are `use<Name>.ts`.', hookFile: false, sharedFile: false, serverReader: false } : placement(config, file);
  if (judged === null) return;
  if (judged.stray !== null) report(null, judged.stray);
  for (const reference of referencesOf(ts, file.sourceFile, file)) {
    if (reference.form !== 'import' || !SERVER_ONLY.has(reference.value) || (judged.serverReader && reference.value === 'server-only')) continue;
    report(reference.node, `\`${reference.value}\` marks server-only code, which is not a hook. The front end reads its back end through the operations of \`modules/api\`, wrapped by the SWR hooks of \`hooks/swr/\`.`);
  }
  if (judged.stray !== null || (!judged.hookFile && !judged.sharedFile)) return;
  const entries = entriesOf(ts, file);
  if (judged.sharedFile) {
    for (const entry of entries) if (isHookName(entry.name)) report(entry.node, `\`${entry.name}\` is a hook exported from the shared helper file. Give it its own \`use<Name>.ts\`.`);
    return;
  }
  const hooks = entries.filter((entry) => !entry.isDefault && isHookName(entry.name));
  const defaults = entries.filter((entry) => entry.isDefault);
  for (const entry of defaults) report(entry.node, 'Export the hook as a named use* function. A default export does not identify the hook this file owns.');
  for (const entry of entries) {
    if (!entry.isDefault && !isHookName(entry.name) && !isSwrKeyName(entry.name)) report(entry.node, `\`${entry.name}\` is exported from a hook file but is not a hook. A hook file exports the hook and at most its SWR key; a helper belongs in \`<domain>.shared.ts\`.`);
  }
  if (hooks.length === 0 && defaults.length === 0) report(null, 'A hook file exports exactly one named use* function that calls a hook. Non-hook helpers belong in the domain\'s shared helper file.');
  if (hooks[1]) report(hooks[1].node, `This file exports ${hooks.length} hooks. One hook per file keeps a hook findable by its name.`);
  if (hooks.length === 0) return;
  const proof = new Proof(ts, file.checker, config, file.bindings.app, file.sourceFile);
  for (const entry of hooks) {
    const local = entry.local();
    if (local === null || !proof.bodyCalls(local)) report(entry.node, `\`${entry.name}\` must be a function that calls a real hook: a React, Redux or SWR hook, a listed library hook or a hook of the app's own \`hooks/\` folders.`);
  }
});
