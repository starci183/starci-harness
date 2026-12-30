import { fragmentRegions } from './fe-fragment.mjs';
import type { Expression, Node, PropertyAccessExpression, SourceFile, TypeChecker } from 'typescript';
import type { TypeScriptApi } from './config.mjs';
import { bare } from './mold-core.mjs';
import { forbiddingPackage } from '../rules/fe-stack.mjs';
import { fileCheck, inSlot, isProductSource, placeOfSpecifier, referencesOf, walkNodes, type FeFile } from './mold-fe.mjs';

/**
 * `fe-stack-forbidden` and `fe-i18n-placement` front-end owner molds: which library a source file may import (FE_STACK_FORBIDDEN), which one i18n stack there is
 * and who builds it (FE_I18N_PLACEMENT), who may import Next navigation (FE_I18N_NAVIGATION), who loads the font (FE_FONT_LOAD)
 * and what a page exports (FE_PAGE_METADATA_MISSING).
 */
export const FE_STACK_IMPORT_RULE_IDS = ['FE_STACK_FORBIDDEN'];
export const FE_I18N_STACK_RULE_IDS = ['FE_I18N_PLACEMENT'];
export const FE_NAVIGATION_RULE_IDS = ['FE_I18N_NAVIGATION'];
export const FE_FONT_OWNER_RULE_IDS = ['FE_FONT_LOAD'];
export const FE_PAGE_METADATA_RULE_IDS = ['FE_PAGE_METADATA_MISSING'];

/** The package a module specifier names, or null for a relative, aliased or node-builtin specifier. */
const packageNameOf = (text: string): string | null => {
  if (text === '' || text.startsWith('.') || text.startsWith('/') || text.startsWith('@/') || text.startsWith('~/') || text.startsWith('node:')) return null;
  const parts = text.split('/');
  if (!text.startsWith('@')) return parts[0] ?? null;
  return parts.length >= 2 && parts[1] !== '' ? `${parts[0]}/${parts[1]}` : null;
};

const forbiddenOf = (specifier: string) => {
  const name = packageNameOf(specifier);
  return name === null ? undefined : forbiddingPackage(name);
};

export const checkFeStackImport = fileCheck(FE_STACK_IMPORT_RULE_IDS[0] as string, ({ ts }, file, report) => {
  if (!isProductSource(file)) return;
  const fragment = fragmentRegions(ts, file.sourceFile);
  for (const { value, node } of referencesOf(ts, file.sourceFile, file)) {
    const entry = forbiddenOf(value);
    if (!entry || fragment.holds(node) || fragment.holdsImport(node)) continue;
    const canonical = entry.canonical.length ? entry.canonical.map((name: string) => `\`${name}\``).join(', ') : 'the canonical library of the concern';
    report(node, `\`${packageNameOf(value)}\` is a forbidden alternative for the ${entry.concern} concern of the front-end stack. The stack has one library per concern, the same in every app: use ${canonical}. ${entry.why ?? ''}`);
  }
});

/** Another i18n stack; one the fe-stack catalog forbids by name is the stack mold's finding. */
const OTHER_I18N = /^(?:react-i18next|i18next|next-i18next|react-intl|next-translate|typesafe-i18n|rosetta)(?:\/.*)?$|^@lingui\/.+$/;

/** The next-intl stack factories: module specifier to the export that builds one layer of the stack. */
const STACK_FACTORIES = new Map<string, string>([
  ['next-intl/routing', 'defineRouting'],
  ['next-intl/navigation', 'createNavigation'],
  ['next-intl/server', 'getRequestConfig'],
  ['next-intl/middleware', 'default'],
]);

/** The next-intl factory a callee reaches through the import that binds it, else null. */
function stackFactory(ts: TypeScriptApi, checker: TypeChecker, written: Expression): string | null {
  const callee = bare(ts, written);
  const object = ts.isPropertyAccessExpression(callee) ? bare(ts, callee.expression) : null;
  const namespaced = object !== null && ts.isIdentifier(object);
  const bound = object !== null && ts.isIdentifier(object) ? object : callee;
  if (!ts.isIdentifier(bound)) return null;
  const declaration = checker.getSymbolAtLocation(bound)?.declarations?.[0];
  if (!declaration) return null;
  let exported: string | null = null;
  if (namespaced) exported = ts.isNamespaceImport(declaration) ? (callee as PropertyAccessExpression).name.text : null;
  else if (ts.isImportSpecifier(declaration)) exported = (declaration.propertyName ?? declaration.name).text;
  else if (ts.isImportClause(declaration)) exported = 'default';
  let parent: Node | undefined = declaration;
  while (parent && !ts.isImportDeclaration(parent)) parent = parent.parent;
  if (!parent || !ts.isStringLiteral(parent.moduleSpecifier) || exported === null) return null;
  if (STACK_FACTORIES.get(parent.moduleSpecifier.text) !== exported) return null;
  return exported === 'default' ? 'createMiddleware' : exported;
}

export const checkFeSecondI18nStack = fileCheck(FE_I18N_STACK_RULE_IDS[0] as string, ({ ts }, file, report) => {
  for (const reference of referencesOf(ts, file.sourceFile, file)) {
    if (reference.form === 'import' && OTHER_I18N.test(reference.value) && !forbiddenOf(reference.value)) {
      report(reference.node, `\`${reference.value}\` is a second i18n stack. Two stacks decide the language twice and disagree at the edges. Use \`next-intl\` through \`modules/i18n\`.`);
    }
  }
});

export const checkFeI18nModule = fileCheck(FE_I18N_STACK_RULE_IDS[0] as string, ({ ts, config }, file, report) => {
  const proxy = file.slot === 'fe.source-root-pinned' && file.role === 'proxy';
  for (const reference of referencesOf(ts, file.sourceFile, file)) {
    if (!proxy || (reference.form !== 'import' && reference.form !== 'export') || reference.allTypes) continue;
    if (reference.value === 'next-intl/navigation' || placeOfSpecifier(config, file, reference.value)?.slot === 'fe.modules.routes') {
      report(reference.node, `The proxy imports navigation runtime through ${reference.value}. Build the proxy with \`createProxy\` of \`@starci/next-i18n/proxy\` over the i18n description; the proxy must not evaluate the routes/navigation barrel.`);
    }
  }
  if (!file.sourceFile.text.includes('next-intl/')) return;
  walkNodes(ts, file.sourceFile, (node) => {
    if (!ts.isCallExpression(node)) return;
    const name = stackFactory(ts, file.checker, node.expression);
    if (name) report(node, `\`${name}\` builds the next-intl stack in the app. Describe the languages with \`defineI18n\` and use \`createProxy\`, \`createI18nNavigation\`, \`createRequestConfig\` and \`createReadLocaleSegment\` of \`@starci/next-i18n\`.`);
  });
});

/** The router helpers of `next/navigation` that do not know the locale. */
const LOCALE_BLIND = new Set(['useRouter', 'usePathname', 'redirect', 'permanentRedirect']);

const isNavigationOwner = (file: FeFile, apps: number): boolean =>
  inSlot(file, 'fe.package.i18n') || (inSlot(file, 'fe.modules.routes') && apps === 1)
  || (file.slot === 'fe.source-root-pinned' && file.role === 'proxy') || (file.slot === 'fe.route' && file.role === 'global-error');

export const checkFeNavigation = fileCheck(FE_NAVIGATION_RULE_IDS[0] as string, ({ ts, config }, file, report) => {
  if (isNavigationOwner(file, config.apps.length)) return;
  for (const statement of file.sourceFile.statements) {
    if (!ts.isImportDeclaration(statement) || statement.importClause?.isTypeOnly || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
    const source = statement.moduleSpecifier.text;
    if (source === 'next/link') report(statement, '`next/link` does not know the locale: a link built with it drops the `[locale]` prefix. Import Link from the locale-aware public routes entry or shared i18n package.');
    const bindings = statement.importClause?.namedBindings;
    if (source !== 'next/navigation' || !bindings || !ts.isNamedImports(bindings)) continue;
    for (const element of bindings.elements) {
      const name = (element.propertyName ?? element.name).text;
      if (!element.isTypeOnly && LOCALE_BLIND.has(name)) report(element, `\`${name}\` from \`next/navigation\` does not know the locale. Import it from the locale-aware public routes entry or shared i18n package.`);
    }
  }
});

/** The files that may import `next/font`: the brand font module of an app or of a shared brand package, and the root layout. */
const FONT_OWNER = /(?:^|\/)(?:brand\/(?:src\/)?font\.[cm]?[jt]sx?|src\/app\/(?:\[[^/\]]+\]\/)?layout\.[jt]sx?)$/;

export const checkFeFontOwner = fileCheck(FE_FONT_OWNER_RULE_IDS[0] as string, ({ ts }, file, report) => {
  if (FONT_OWNER.test(file.rel)) return;
  const fragment = fragmentRegions(ts, file.sourceFile);
  for (const reference of referencesOf(ts, file.sourceFile, file)) {
    if (reference.form !== 'import' || reference.typeOnly || !/^next\/font(?:\/|$)/.test(reference.value)) continue;
    if (fragment.holds(reference.node) || fragment.holdsImport(reference.node)) continue;
    report(reference.node, `\`${reference.value}\` is imported outside the brand font module. One module loads the app's face (\`modules/brand/font.ts\`, or \`font\` of the shared brand package) and the root layout puts its class on \`<body>\`.`);
  }
});

/** The names a file exports by a statement of its own. */
function exportedNames(ts: TypeScriptApi, sourceFile: SourceFile): Set<string> {
  const names = new Set<string>();
  for (const statement of sourceFile.statements) {
    if (ts.isExportDeclaration(statement) && statement.exportClause && ts.isNamedExports(statement.exportClause)) {
      for (const element of statement.exportClause.elements) if (ts.isIdentifier(element.name)) names.add(element.name.text);
    }
    const modifiers = ts.canHaveModifiers(statement) ? ts.getModifiers(statement) ?? [] : [];
    if (!modifiers.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword) || modifiers.some((modifier) => modifier.kind === ts.SyntaxKind.DefaultKeyword)) continue;
    if (ts.isVariableStatement(statement)) for (const declaration of statement.declarationList.declarations) if (ts.isIdentifier(declaration.name)) names.add(declaration.name.text);
    const named = statement as { name?: Node };
    if (named.name && ts.isIdentifier(named.name)) names.add(named.name.text);
  }
  return names;
}

export const checkFePageMetadata = fileCheck(FE_PAGE_METADATA_RULE_IDS[0] as string, ({ ts }, file, report) => {
  if (file.slot !== 'fe.route' || file.role !== 'page') return;
  const names = exportedNames(ts, file.sourceFile);
  if (names.has('metadata') || names.has('generateMetadata')) return;
  report(null, 'This page exports neither `metadata` nor `generateMetadata`, so it ships with whatever title its layout has. Export `metadata` (or `generateMetadata` when the title comes from data), from the message catalogue.');
});
