import type { Node } from 'typescript';
import { allowsFile } from '../allows.mjs';
import { bare, wrapped } from './mold-core.mjs';
import { fileCheck, isProductSource, referencesOf, walkNodes } from './mold-fe.mjs';

/**
 * `fe-swr-outside-family` `fe-swr-mold` (FE_SWR_OUTSIDE_FAMILY): the request hooks of SWR belong to the files the SWR family names. Who may use them
 * is judged by place; a namespace import is followed to the members read from it.
 */
export const FE_SWR_OWNER_RULE_IDS = ['FE_SWR_OUTSIDE_FAMILY'];

/** Cache providers and revalidation may be used anywhere; only the request hooks are owned. */
const isRequestHook = (name: string | null): boolean => name === null || /^useSWR(?:Immutable|Infinite|Mutation|Subscription)?$/.test(name) || name === 'default';
const swrSource = (value: string): boolean => value === 'swr' || value.startsWith('swr/');
const MESSAGE = 'SWR request hooks belong in hooks/swr/. Call the operation\'s wrapper hook here; cache providers and revalidation remain available to consumers.';

export const checkFeSwrOwner = fileCheck(FE_SWR_OWNER_RULE_IDS[0] as string, ({ ts, config }, file, report) => {
  if (!isProductSource(file) || !file.sourceFile.text.includes('swr')) return;
  if (file.slot === 'fe.hooks.swr' && !file.role && allowsFile(config.hfs, file.rel)?.allowed === true) return;
  const namespaces: Node[] = [];
  for (const reference of referencesOf(ts, file.sourceFile, file)) {
    if (!swrSource(reference.value) || reference.typeOnly) continue;
    const { node, form } = reference;
    if (form === 'import' && ts.isImportDeclaration(node)) {
      const clause = node.importClause;
      const bindings = clause?.namedBindings;
      const named = bindings && ts.isNamedImports(bindings) ? bindings.elements.filter((element) => !element.isTypeOnly) : [];
      if (clause?.name || named.some((element) => isRequestHook((element.propertyName ?? element.name).text))) report(node, MESSAGE);
      if (bindings && ts.isNamespaceImport(bindings)) namespaces.push(bindings.name);
    } else if (form === 'export' && ts.isExportDeclaration(node)) {
      const clause = node.exportClause;
      if (!clause || !ts.isNamedExports(clause) || clause.elements.some((element) => !element.isTypeOnly && isRequestHook((element.propertyName ?? element.name).text))) report(node, MESSAGE);
    } else report(node, MESSAGE);
  }
  if (namespaces.length === 0) return;
  const owned = new Set(namespaces.map((name) => file.checker.getSymbolAtLocation(name)));
  walkNodes(ts, file.sourceFile, (node) => {
    if (!ts.isIdentifier(node) || namespaces.includes(node) || ts.isTypeReferenceNode(node.parent) || ts.isQualifiedName(node.parent) || !owned.has(file.checker.getSymbolAtLocation(node))) return;
    const used = wrapped(ts, node);
    const parent = used.parent;
    let member: string | null = null;
    if (ts.isPropertyAccessExpression(parent) && parent.expression === used) member = parent.name.text;
    else if (ts.isElementAccessExpression(parent) && parent.expression === used) {
      const key = bare(ts, parent.argumentExpression);
      if (ts.isStringLiteralLike(key)) member = key.text;
    }
    // Passing or destructuring the namespace also makes its request hooks available outside the family.
    if (isRequestHook(member)) report(node, MESSAGE);
  });
});
