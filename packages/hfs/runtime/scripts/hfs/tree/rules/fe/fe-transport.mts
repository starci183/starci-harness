// fe-transport.mts - who imports the client libraries (FE_TRANSPORT_OWNER): each library of the transport has one home, a repository
// holds one client folder and one outcome union, and every operation runs through them.
import path from 'node:path';
import { forbiddingPackage } from '../../../rules/fe/fe-stack.mjs';
import type { Judging, TreeRule } from '../../rule.mjs';
import type { Skeleton } from '../../skeleton.mjs';
import { belowRoot, feTreeOf, inSlot, isApiLayer, packageNameOf, referencesOf, topValues, importedFrom, type FeFile } from './fe-kit.mjs';

const RULE = 'FE_TRANSPORT_OWNER';

const isApiRest = (file: FeFile): boolean => {
  if (!inSlot(file, 'fe.modules.api', 'fe.package.api')) return false;
  const below = belowRoot(file).split('/');
  return (below[0] === 'src' ? below[1] : below[0]) === 'rest';
};

/** The canonical transport libraries and the one place each may be imported. */
const PLACED = new Map<string, { readonly where: string; readonly allowed: (file: FeFile) => boolean }>([
  ['@apollo/client', { where: 'the API layer (`modules/api`)', allowed: isApiLayer }],
  ['axios', { where: 'the REST calls of the API layer (`modules/api/rest/`)', allowed: isApiRest }],
  ['socket.io-client', { where: '`hooks/socketio/`', allowed: file => inSlot(file, 'fe.hooks.socketio') }],
  ['graphql-ws', { where: 'the Apollo clients of the API layer (`modules/api/graphql/clients/`)', allowed: file => inSlot(file, 'fe.transport.client', 'fe.package.api.client') }],
]);
const OTHER = new Set(['ky', 'ky-universal', 'got', 'node-fetch', 'undici', 'cross-fetch', 'isomorphic-fetch', 'superagent', 'ofetch', 'whatwg-fetch', 'graphql-request', 'urql', 'next-urql', 'apollo-client']);
const OTHER_PREFIXES = ['@apollo/', '@urql/', 'apollo-'];

/** A library imported outside its home, and a second transport wherever it stands. */
const judgeHomes = ({ report }: Judging, file: FeFile): void => {
  for (const use of referencesOf(file.skeleton)) {
    if (!use.runtime) continue;
    const name = packageNameOf(use.specifier);
    if (name === null || forbiddingPackage(name)) continue;
    const placed = PLACED.get(name);
    if (placed) {
      if (!placed.allowed(file)) report(RULE, file.rel, use.from, `\`${name}\` is imported outside ${placed.where}, the one place the front-end stack gives it. Call an operation of \`modules/api\` through its SWR hook (\`hooks/swr/\`), or listen through \`hooks/socketio/\`.`);
    } else if (OTHER.has(name) || OTHER_PREFIXES.some(prefix => name.startsWith(prefix))) {
      report(RULE, file.rel, use.from, `\`${use.specifier}\` is a second HTTP transport. The front end talks to its back end through Apollo (\`modules/api/graphql\`) and the axios REST calls (\`modules/api/rest\`).`);
    }
  }
};

/** Packages that send HTTP requests: a second transport when a file imports one (axios only outside the api owner). */
const HTTP_LIBRARIES = new Set(['axios', 'ky', 'ky-universal', 'got', 'node-fetch', 'undici', 'cross-fetch', 'isomorphic-fetch', 'superagent', 'ofetch', 'whatwg-fetch']);
const APP_CLIENT_SLOT = 'fe.transport.client';
const APP_OUTCOME_SLOT = 'fe.transport.outcome';
const PACKAGE_API_SLOT = 'fe.package.api';
const CLIENT_SLOTS = new Set([APP_CLIENT_SLOT, 'fe.package.api.client']);
const STREAM_SLOT = 'fe.transport.stream';
const API_OWNER_SLOTS = new Set(['fe.modules.api', PACKAGE_API_SLOT, ...CLIENT_SLOTS]);
const OPERATION_SLOTS = new Set(['fe.modules.api', PACKAGE_API_SLOT]);
const OPERATION_FILE = /^(?:query|mutation|subscription)-[^/]+\.ts$/u;
const STREAM_OPERATION_FILE = /^stream-[^/]+\.ts$/u;
const NO_CLIENT = "the repository has no transport client. Create the one Apollo client folder (packages/<family>-api/src/graphql/clients/, or the only app's modules/api/graphql/clients/) and call the back end through it.";

/** A file of a slot with the root of its slot instance. */
interface TransportFile { readonly rel: string; readonly skeleton: Skeleton; readonly slot: string; readonly root: string; readonly app: string | undefined }

/** Findings on every copy when there are several, and on an app's own copy in a repository where several apps call the back end. */
const reportMultiplicity = ({ report }: Judging, items: readonly TransportFile[], noun: string, calling: readonly string[]): void => {
  const list = items.map(item => item.root).join(', ');
  for (const item of items) {
    if (items.length > 1) report(RULE, item.rel, item.skeleton.start, `The repository has ${items.length} ${noun}s (${list}); it has exactly one: the api package's (packages/<family>-api/src/graphql/) when the apps share it, or the only app's. Keep one and delete the others.`);
    else if ((item.slot === APP_CLIENT_SLOT || item.slot === APP_OUTCOME_SLOT) && calling.length > 1) {
      report(RULE, item.rel, item.skeleton.start, `${item.root} is an app's ${noun} in a repository of ${calling.length} apps that call the back end (${calling.join(', ')}); a repository where several apps call the back end keeps its one ${noun} in the api package (packages/<family>-api/src/graphql/).`);
    }
  }
};

/** A `new ApolloClient` written outside a function body. */
const constructions = (skeleton: Skeleton) => topValues(skeleton).filter((value) => {
  if (value.is !== 'new' || value.of.is !== 'name') return false;
  const from = importedFrom(skeleton, value.of.name);
  return from?.name === 'ApolloClient' && from.specifier.startsWith('@apollo/client');
});

const oneTransport = (judging: Judging): void => {
  const { tree, report } = judging;
  const fe = feTreeOf(tree);
  const files: TransportFile[] = [...fe.files.values()].flatMap(file => (file.slot === null || file.tier === 'e2e' ? [] : [{ rel: file.rel, skeleton: file.skeleton, slot: file.slot, root: file.root || file.rel, app: file.bindings['app'] }]));
  const byRel = new Map(files.map(file => [file.rel, file]));
  const clients = files.filter(file => CLIENT_SLOTS.has(file.slot));
  const clientRels = new Set(clients.map(file => file.rel));
  const byRoot = new Map<string, TransportFile>();
  for (const file of [...clients].sort((a, b) => a.rel.localeCompare(b.rel))) if (!byRoot.has(file.root)) byRoot.set(file.root, file);
  const instances = [...byRoot.values()];
  const outcomes = files.filter(file => tree.config.hfs.slot(file.slot)?.outcomeHome === true).map(file => ({ ...file, root: file.rel }));
  const transport = instances.length ? instances.map(item => item.root).join(', ') : 'no client exists yet';
  const owned = instances.length ? `the repository has one transport (${transport}). Call the back end through a modules/api operation and take its GraphQLResponse.` : NO_CLIENT;
  const slotOfTo = (rel: string): string => byRel.get(rel)?.slot ?? '';

  // The apps that call the back end: those holding a file of an api owner slot or importing one of the api package.
  const calling = new Set(files.filter(file => API_OWNER_SLOTS.has(file.slot) && file.slot !== PACKAGE_API_SLOT).map(file => file.app));
  for (const link of tree.links) {
    const app = byRel.get(link.from)?.app;
    if (app && slotOfTo(link.to).startsWith(PACKAGE_API_SLOT)) calling.add(app);
  }
  const apps = tree.config.hfs.repo.apps.filter(item => item.kind === 'next').map(item => item.name).filter(name => calling.has(name));
  reportMultiplicity(judging, instances, 'transport client', apps);
  reportMultiplicity(judging, outcomes, 'GraphQLResponse union', apps);

  for (const file of files) {
    const isClientFile = clientRels.has(file.rel);
    if (!isClientFile) for (const value of constructions(file.skeleton)) report(RULE, file.rel, value.at, `${file.rel} constructs an ApolloClient outside the transport client folder; ${owned}`);
    for (const use of referencesOf(file.skeleton)) {
      const library = use.specifier.split('/')[0] ?? '';
      if (!HTTP_LIBRARIES.has(library) || (library === 'axios' && API_OWNER_SLOTS.has(file.slot))) continue;
      const where = library === 'axios' ? 'axios belongs to the api owner (modules/api/rest, the api package) only: call their functions' : `the transport is Apollo GraphQL (${transport}) with axios for the rest calls of modules/api/rest`;
      report(RULE, file.rel, use.from, `${use.specifier} is a second HTTP transport in ${file.rel}; ${where}.`);
    }
    const links = (tree.from.get(file.rel) ?? []).filter(link => link.runtime);
    const base = path.posix.basename(file.rel);
    if (OPERATION_SLOTS.has(file.slot) && OPERATION_FILE.test(base)) {
      const isReaching = links.some(link => clientRels.has(link.to) || (file.slot !== PACKAGE_API_SLOT && slotOfTo(link.to).startsWith(PACKAGE_API_SLOT)));
      if (!isReaching) report(RULE, file.rel, file.skeleton.start, `${file.rel} is a GraphQL operation that does not import the transport client; an operation runs through the repository's one Apollo client, never through its own transport.`);
    }
    const isStreamOperation = file.slot === 'fe.modules.api' && STREAM_OPERATION_FILE.test(base) && path.posix.basename(path.posix.dirname(path.posix.dirname(file.rel))) === 'sse';
    if (isStreamOperation && !links.some(link => slotOfTo(link.to) === STREAM_SLOT)) {
      report(RULE, file.rel, file.skeleton.start, `${file.rel} is a stream operation that does not import the stream reader (modules/api/sse/clients); a stream operation runs on the transport client layer's reader, never on a fetch of its own.`);
    }
    if (file.slot !== STREAM_SLOT && !isStreamOperation && links.some(link => slotOfTo(link.to) === STREAM_SLOT)) {
      report(RULE, file.rel, file.skeleton.start, `${file.rel} imports the stream reader (modules/api/sse/clients); only a stream operation (sse/<area>/stream-<channel>.ts) reads a server-sent-events stream.`);
    }
  }
};

const transportOwner: TreeRule = {
  codes: [RULE], sides: ['fe'],
  judge(judging) {
    for (const file of feTreeOf(judging.tree).sources) judgeHomes(judging, file);
    oneTransport(judging);
  },
};

export const FE_TRANSPORT_RULES: readonly TreeRule[] = [transportOwner];
