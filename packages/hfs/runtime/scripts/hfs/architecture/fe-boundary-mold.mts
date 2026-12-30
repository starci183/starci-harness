import type { Identifier, Node } from 'typescript';
import type { TypeScriptApi } from './config.mjs';
import { bare } from './mold-core.mjs';
import { clientDirective, fileCheck, inSlot, isProductSource, prologue, referencesOf, walkNodes, type FeFile, type Reference } from './mold-fe.mjs';

/**
 * `fe-client-boundary` front-end boundary molds: where `"use client"` may stand (FE_CLIENT_BOUNDARY), what a client file may import
 * (FE_CLIENT_SERVER_IMPORT), which module carries `import "server-only"` (FE_SERVER_ONLY_MARK) and who may touch web storage
 * (FE_STORAGE_OUTSIDE_MODULES).
 */
export const FE_CLIENT_MARK_RULE_IDS = ['FE_CLIENT_BOUNDARY'];
export const FE_CLIENT_IMPORT_RULE_IDS = ['FE_CLIENT_SERVER_IMPORT'];
export const FE_SERVER_MARK_RULE_IDS = ['FE_SERVER_ONLY_MARK'];
export const FE_WEB_STORAGE_RULE_IDS = ['FE_STORAGE_OUTSIDE_MODULES'];

const FRAMEWORK_CLIENT_ROLES = new Set<string | null>(['error', 'global-error', 'providers']);

/** Where the directive is a legitimate boundary: an error boundary or providers wrapper, an interactive unit, or client state. */
function isBoundary(file: FeFile): boolean {
  if (file.slot === 'fe.route' && FRAMEWORK_CLIENT_ROLES.has(file.role)) return true;
  if (file.slot === 'fe.components') return file.kind === 'leaves' || (file.kind === 'blocks' && file.role === 'entry');
  if (file.slot === 'fe.feature' && file.kind === 'overlays' && file.role === 'entry') return true;
  if (file.slot === 'fe.package.ui' && (file.kind === 'branches' || file.kind === 'leaves')) return true;
  return (file.slot === 'fe.components.providers' && file.role === 'entry') || file.tier === 'hooks' || inSlot(file, 'fe.redux', 'fe.modules.toast');
}

/** The slot a file fills in the route tree, when it fills one. */
function routeFill(file: FeFile): string | null {
  if (file.slot === 'fe.route' && file.role !== null) return file.role;
  if (file.slot === 'fe.feature' && file.kind === 'pages') return 'page owner';
  if (file.slot === 'fe.feature' && file.kind === 'layouts') return 'layout owner';
  return null;
}

export const checkFeClientMark = fileCheck(FE_CLIENT_MARK_RULE_IDS[0] as string, ({ ts }, file, report) => {
  if (isBoundary(file)) return;
  const directive = clientDirective(ts, file.sourceFile);
  if (!directive) return;
  const slot = routeFill(file);
  report(directive, slot
    ? `\`"use client"\` on a ${slot}. Routes, pages and layouts are server components: keep the ${slot} a server component that renders a client component, and put the directive on that block's \`index.tsx\`; context providers go in the route tree's \`providers.tsx\`.`
    : '`"use client"` here is not at an interaction boundary. The directive belongs on the `index.tsx` of the interactive block or overlay, on a leaf, on `error.tsx`/`global-error.tsx`, on the route tree\'s `providers.tsx`, or on the client state of the stack (`components/providers/<name>/index.tsx`, `hooks/`, `redux/`, `modules/toast/`).');
});

const NODE_BUILTINS = /^(?:node:.+|fs|fs\/promises|path|os|net|tls|http|https|http2|child_process|cluster|crypto|stream|zlib|dns|worker_threads)$/;

/** A server API: the request-scoped Next APIs, the server half of next-intl, a Node built-in. */
const serverApiReason = (source: string): string | null => {
  if (source === 'next/headers' || source === 'next/server' || source === 'next-intl/server') return `\`${source}\``;
  return NODE_BUILTINS.test(source) ? `\`${source}\`` : null;
};

export const checkFeClientImport = fileCheck(FE_CLIENT_IMPORT_RULE_IDS[0] as string, ({ ts }, file, report) => {
  if (!clientDirective(ts, file.sourceFile)) return;
  for (const reference of referencesOf(ts, file.sourceFile, file)) {
    if (reference.form !== 'import' || reference.typeOnly) continue;
    const what = reference.value === 'server-only' ? '`server-only`' : serverApiReason(reference.value);
    if (what) report(reference.node, `This client component imports ${what}, which exists only on the server. Read the data through an SWR hook of \`hooks/swr\` over an operation of \`modules/api\`, and keep request-scoped server APIs in server components.`);
  }
});

/** True when a file's first statement after the directive prologue is `import "server-only"`. */
function isMarked(ts: TypeScriptApi, statements: readonly Node[]): boolean {
  const first = statements[0];
  return first !== undefined && ts.isImportDeclaration(first) && !first.importClause && ts.isStringLiteral(first.moduleSpecifier) && first.moduleSpecifier.text === 'server-only';
}

const markedSource = (ts: TypeScriptApi, file: FeFile, reference: Reference): boolean => {
  const specifier = (reference.node as { moduleSpecifier?: Node }).moduleSpecifier;
  if (!specifier) return false;
  const symbol = file.checker.getSymbolAtLocation(specifier);
  const target = symbol?.valueDeclaration ?? symbol?.declarations?.[0];
  if (!target || !ts.isSourceFile(target) || target.isDeclarationFile) return false;
  return isMarked(ts, target.statements.slice(prologue(ts, target.statements).length));
};

/** Components and surfaces are judged by where client code reaches them, not by a marker; route files are server by construction. */
export const checkFeServerMark = fileCheck(FE_SERVER_MARK_RULE_IDS[0] as string, ({ ts }, file, report) => {
  if (file.slot === null || file.tier === 'route' || file.tier === 'components' || file.tier === 'feature') return;
  const statements = file.sourceFile.statements;
  if (clientDirective(ts, file.sourceFile) || isMarked(ts, statements.slice(prologue(ts, statements).length))) return;
  for (const reference of referencesOf(ts, file.sourceFile, file)) {
    if ((reference.form !== 'import' && reference.form !== 'export') || reference.allTypes || reference.value === 'server-only') continue;
    const what = serverApiReason(reference.value) ?? (markedSource(ts, file, reference) ? `\`${reference.value}\` (a module that is itself server-only)` : null);
    if (what) report(reference.node, `This module imports ${what}, which exists only on the server, but it does not start with \`import "server-only"\`. Without the marker nothing stops a client component from importing it. Make \`import "server-only"\` the first statement of the file.`);
  }
});

const STORAGE = new Set(['localStorage', 'sessionStorage']);
const MODULE_TIERS = new Set<string | null>(['foundation', 'modules', 'transport']);

/** Whether an identifier named like a storage is one a reader of this file reaches it by. */
function reachesStorage(ts: TypeScriptApi, node: Identifier): boolean {
  const parent = node.parent;
  if (ts.isPropertyAccessExpression(parent) && parent.name === node) {
    const object = bare(ts, parent.expression);
    return ts.isIdentifier(object) && (object.text === 'window' || object.text === 'globalThis');
  }
  if ((ts.isPropertyAssignment(parent) || ts.isPropertySignature(parent) || ts.isPropertyDeclaration(parent)) && parent.name === node) return false;
  if (ts.isQualifiedName(parent) && parent.right === node) return false;
  return true;
}

export const checkFeWebStorage = fileCheck(FE_WEB_STORAGE_RULE_IDS[0] as string, ({ ts }, file, report) => {
  if (!isProductSource(file) || MODULE_TIERS.has(file.tier) || !/localStorage|sessionStorage/.test(file.sourceFile.text)) return;
  walkNodes(ts, file.sourceFile, (node) => {
    if (!ts.isIdentifier(node) || !STORAGE.has(node.text) || !reachesStorage(ts, node)) return;
    report(node, `\`${node.text}\` here, outside \`modules/\`. Storage does not exist on the server and throws in private windows and on a full quota. Put the read and write behind a hook or a module that guards both and let the block call that.`);
  });
});
