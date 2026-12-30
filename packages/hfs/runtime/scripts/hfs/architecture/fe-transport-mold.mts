import type { Identifier, Node, ObjectBindingPattern } from 'typescript';
import type { TypeScriptApi } from './config.mjs';
import { bare, wrapped } from './mold-core.mjs';
import { forbiddingPackage } from '../rules/fe-stack.mjs';
import { belowRoot, fileCheck, inSlot, isApiLayer, isGlobal, referencesOf, walkNodes, type FeFile } from './mold-fe.mjs';

/**
 * `fe-transport-owner` front-end transport mold (FE_TRANSPORT_OWNER): `fetch` and the other globals that open a connection stand only in the API
 * layer (native WebSocket nowhere), each canonical transport library is imported only in its home, and no other HTTP library exists.
 */
export const FE_WIRE_OWNER_RULE_IDS = ['FE_TRANSPORT_OWNER'];

const isApiRest = (file: FeFile): boolean => {
  if (!inSlot(file, 'fe.modules.api', 'fe.package.api')) return false;
  const below = belowRoot(file).split('/');
  return (below[0] === 'src' ? below[1] : below[0]) === 'rest';
};

interface Placement { where: string; allowed: (file: FeFile) => boolean }

/** The canonical transport libraries and the one place each may be imported. */
const PLACED = new Map<string, Placement>([
  ['@apollo/client', { where: 'the API layer (`modules/api`)', allowed: isApiLayer }],
  ['axios', { where: 'the REST calls of the API layer (`modules/api/rest/`)', allowed: isApiRest }],
  ['socket.io-client', { where: '`hooks/socketio/`', allowed: (file) => inSlot(file, 'fe.hooks.socketio') }],
  ['graphql-ws', { where: 'the Apollo clients of the API layer (`modules/api/graphql/clients/`)', allowed: (file) => inSlot(file, 'fe.transport.client', 'fe.package.api.client') }],
]);
const OTHER = new Set(['ky', 'ky-universal', 'got', 'node-fetch', 'undici', 'cross-fetch', 'isomorphic-fetch', 'superagent', 'ofetch', 'whatwg-fetch', 'graphql-request', 'urql', 'next-urql', 'apollo-client']);
const OTHER_PREFIXES = ['@apollo/', '@urql/', 'apollo-'];

const packageNameOf = (text: string): string | null => {
  if (text === '' || text.startsWith('.') || text.startsWith('/') || text.startsWith('@/') || text.startsWith('~/') || text.startsWith('node:')) return null;
  const parts = text.split('/');
  if (!text.startsWith('@')) return parts[0] ?? null;
  return parts.length >= 2 && parts[1] !== '' ? `${parts[0]}/${parts[1]}` : null;
};

const GLOBAL_OBJECTS = new Set(['globalThis', 'window', 'self', 'global']);
const TRANSPORT_GLOBALS = new Set(['fetch', 'Request', 'EventSource', 'WebSocket', 'XMLHttpRequest', 'navigator']);

interface Use { node: Node; kind: 'fetch' | 'channel' | 'websocket' | 'xhr'; name: string }

const memberName = (ts: TypeScriptApi, node: Node): string | null => {
  if (ts.isPropertyAccessExpression(node)) return node.name.text;
  const key = ts.isElementAccessExpression(node) ? bare(ts, node.argumentExpression) : null;
  return key && ts.isStringLiteralLike(key) ? key.text : null;
};

const useOf = (ts: TypeScriptApi, node: Node, name: string | null): Use | null => {
  if (name === 'fetch') return { node, kind: 'fetch', name };
  if (name === 'WebSocket') return { node, kind: 'websocket', name };
  const used = wrapped(ts, node);
  const constructed = ts.isNewExpression(used.parent) && used.parent.expression === used;
  if ((name === 'Request' || name === 'EventSource') && constructed) return { node, kind: 'channel', name };
  if (name === 'XMLHttpRequest' && constructed) return { node, kind: 'xhr', name };
  if (name !== 'navigator') return null;
  const parent = used.parent;
  return memberName(ts, parent) === 'sendBeacon' && (parent as { expression?: Node }).expression === used ? { node: parent, kind: 'channel', name: 'navigator.sendBeacon' } : null;
};

const destructured = (ts: TypeScriptApi, pattern: ObjectBindingPattern): Use[] => pattern.elements.flatMap((element) => {
  const written = element.propertyName ?? element.name;
  const key = ts.isComputedPropertyName(written) ? written.expression : written;
  const name = ts.isIdentifier(key) && written === key ? key.text : ts.isStringLiteralLike(key) ? key.text : null;
  if (name !== 'fetch' && name !== 'WebSocket') return [];
  return [{ node: element, kind: name === 'fetch' ? 'fetch' as const : 'websocket' as const, name }];
});

/** Whether an identifier reads a value: not a member or declaration name, and not part of a type. */
function isValueRead(ts: TypeScriptApi, node: Identifier): boolean {
  const parent = node.parent as Node & { name?: Node; propertyName?: Node };
  if (ts.isShorthandPropertyAssignment(parent)) return true;
  if (parent.name === node || parent.propertyName === node || ts.isQualifiedName(parent)) return false;
  for (let current: Node = parent; current && !ts.isSourceFile(current) && !ts.isStatement(current); current = current.parent) {
    if (ts.isTypeNode(current) && !ts.isExpressionWithTypeArguments(current)) return false;
  }
  return true;
}

function transportUses(ts: TypeScriptApi, file: FeFile): Use[] {
  const uses: Use[] = [];
  walkNodes(ts, file.sourceFile, (node) => {
    if (!ts.isIdentifier(node)) return;
    const global = GLOBAL_OBJECTS.has(node.text);
    if (!global && !TRANSPORT_GLOBALS.has(node.text)) return;
    if (!isValueRead(ts, node) || !isGlobal(ts, file.sourceFile, node, file.checker)) return;
    if (!global) { const use = useOf(ts, node, node.text); if (use) uses.push(use); return; }
    const used = wrapped(ts, node);
    const parent = used.parent;
    if ((ts.isPropertyAccessExpression(parent) || ts.isElementAccessExpression(parent)) && parent.expression === used) {
      const use = useOf(ts, parent, memberName(ts, parent));
      if (use) uses.push(use);
    } else if (ts.isVariableDeclaration(parent) && parent.initializer === used && ts.isObjectBindingPattern(parent.name)) uses.push(...destructured(ts, parent.name));
  });
  return uses;
}

const OUTSIDE = '`fetch` outside the API layer (`modules/api`, or the shared api package). The front end reaches its back end through one layer. Call an operation of `modules/api` through its SWR hook (`hooks/swr/`).';

export const checkFeWireOwner = fileCheck(FE_WIRE_OWNER_RULE_IDS[0] as string, ({ ts }, file, report) => {
  const layer = isApiLayer(file);
  if (/fetch|Request|EventSource|WebSocket|XMLHttpRequest|sendBeacon/.test(file.sourceFile.text)) {
    for (const use of transportUses(ts, file)) {
      if (use.kind === 'xhr') report(use.node, '`XMLHttpRequest` is a second transport. Use an operation of the API layer (`modules/api`).');
      else if (use.kind === 'websocket') report(use.node, 'Native `WebSocket` is a second realtime transport. Use socket.io-client in `hooks/socketio/`.');
      else if (layer) continue;
      else if (use.kind === 'fetch') report(use.node, OUTSIDE);
      else report(use.node, `\`${use.name}\` opens a connection outside the API layer. The API layer (\`modules/api\`) owns every request; realtime is the socket.io client of \`hooks/socketio/\`.`);
    }
  }
  for (const reference of referencesOf(ts, file.sourceFile, file)) {
    if (reference.typeOnly) continue;
    const name = packageNameOf(reference.value);
    if (name === null || forbiddingPackage(name)) continue;
    const placed = PLACED.get(name);
    if (placed) {
      if (!placed.allowed(file)) report(reference.node, `\`${name}\` is imported outside ${placed.where}, the one place the front-end stack gives it. Call an operation of \`modules/api\` through its SWR hook (\`hooks/swr/\`), or listen through \`hooks/socketio/\`.`);
    } else if (OTHER.has(name) || OTHER_PREFIXES.some((prefix) => name.startsWith(prefix))) {
      report(reference.node, `\`${reference.value}\` is a second HTTP transport. The front end talks to its back end through Apollo (\`modules/api/graphql\`) and the axios REST calls (\`modules/api/rest\`).`);
    }
  }
});
