// be-doors-rest.mts - in a back end whose default door is GraphQL, a REST route has a declared place (an operation table) or a reason at the route:
// BE_REST_DOOR_EVIDENCE and BE_REST_ROUTE_UNDECLARED. A reason is told by decorators, parameters and the written return type.
import { calledName, entryOf, type Ask } from '../../../ask.mjs';
import type { Judging, TreeRule } from '../../../rule.mjs';
import type { SideTree, TreeFile } from '../../../side-tree.mjs';
import type { Class, Decorator, Member, Parameter, Value, Written } from '../../../skeleton.mjs';
import {
  declaredClasses, decoratedBy, injectedOf, isDecoratorOf, isOwner, isPackage, isSpec, KIND_DOOR_SLOTS, lastName, ownerName, slotName,
} from './be-doors-shared.mjs';

const NEST = '@nestjs/common';
const ROUTES: readonly string[] = ['Get', 'Post', 'Put', 'Patch', 'Delete', 'All', 'Options', 'Head', 'Sse'];
const READ_ROUTES = ['Get', 'Head'];
const WRITE_PARAMETERS = ['Body', 'Session', 'UploadedFile', 'UploadedFiles'];
const FILE_INTERCEPTORS = ['FileInterceptor', 'FilesInterceptor', 'AnyFilesInterceptor', 'FileFieldsInterceptor'];
const REST_REASONS: readonly string[] = ['Health', 'AuthHandshake', 'SignedWebhook', 'PodBearer'];
const CREDENTIAL_HEADERS: readonly string[] = ['authorization', 'cookie'];
const SSE_SLOT = 'be.feature.realtime.sse';

interface Route { readonly ask: Ask; readonly tree: SideTree; readonly file: TreeFile; readonly controller: Class; readonly method: Member }

/** A name exported by the app's domain identity capability, not a local one of the same spelling. A root package sees none. */
const isIdentity = ({ ask, file }: Route, written: string, name: string): boolean => {
  if (isPackage(file.rel)) return false;
  const origin = ask.origin(file.rel, written);
  return origin?.name === name && origin.file !== null && isOwner(ask, origin.file, 'domain', 'identity');
};

/** Whether an origin is `name` declared by the capability `platform/operations`. */
const operations = ({ ask, file }: Route, rel: string, written: string, name: string): boolean => {
  if (isPackage(file.rel)) return false;
  const origin = ask.origin(rel, written);
  return origin?.name === name && origin.file !== null && ask.slotOf(origin.file) === 'be.platform' && ownerName(ask, origin.file) === 'operations';
};

const option = (decorator: Decorator, name: string): Value | undefined => entryOf(decorator.args?.[0], name);
const literalText = (value: Value | undefined): string | null => (value?.is === 'literal' && typeof value.value === 'string' ? value.value : null);

/** The `PublicReason` member name of an `@Public({ reason })` of the identity capability, or null. */
const publicReason = (route: Route, decorator: Decorator): string | null => {
  if (!isIdentity(route, decorator.name, 'Public')) return null;
  const reason = option(decorator, 'reason');
  if (reason?.is !== 'name' || !reason.name.includes('.')) return null;
  return isIdentity(route, reason.name.slice(0, reason.name.lastIndexOf('.')), 'PublicReason') ? lastName(reason.name) : null;
};

const headerArguments = ({ ask, file }: Route, parameter: Parameter): (Value | undefined)[] =>
  (parameter.decorators ?? []).filter(decorator => isDecoratorOf(ask, file.rel, decorator, NEST, 'Headers')).map(decorator => decorator.args?.[0]);

const readsBearer = (route: Route): boolean =>
  (route.method.parameters ?? []).some(parameter => headerArguments(route, parameter).some(name => literalText(name)?.toLowerCase() === 'authorization'));

/** A `PublicReason.PublicAsset` door reads, takes no credential in its parameters and injects no bus that writes. */
const isPublicAsset = (route: Route): boolean => {
  const { ask, file, controller, method } = route;
  if (![...method.decorators ?? [], ...controller.decorators ?? []].some(decorator => publicReason(route, decorator) === 'PublicAsset')) return false;
  const routes = (method.decorators ?? []).filter(decorator => isDecoratorOf(ask, file.rel, decorator, NEST, ROUTES));
  if (routes.length === 0 || !routes.every(decorator => isDecoratorOf(ask, file.rel, decorator, NEST, READ_ROUTES))) return false;
  for (const parameter of method.parameters ?? []) {
    if (decoratedBy(ask, file.rel, parameter.decorators, NEST, WRITE_PARAMETERS)) return false;
    if (headerArguments(route, parameter).some(name => name === undefined || CREDENTIAL_HEADERS.includes(literalText(name)?.toLowerCase() ?? ''))) return false;
  }
  return !injectedOf(ask, file.rel, controller, false).some(given => ask.origins(file.rel, given.type)
    .some(origin => origin.module === '@nestjs/cqrs' && (origin.name === 'CommandBus' || origin.name === 'EventBus')));
};

/** What a method is written to answer, its `Promise` taken off. */
const answered = (type: Written | undefined): Written | undefined => (type?.is === 'name' && type.name === 'Promise' ? type.args?.[0] : type);

/** Whether the written answer of the method is a stream of bytes. */
const answersBytes = ({ ask, file, method }: Route): boolean => ask.origins(file.rel, answered(method.type))
  .some(origin => (origin.name === 'StreamableFile' && origin.module === NEST) || (origin.name === 'ReadStream' && (origin.module === 'fs' || origin.module === 'node:fs')));

/** The constant of a `defineOperations` table a written type names, as `file\0name`. */
const tableOf = (route: Route, rel: string, type: Written | undefined, seen: Set<string> = new Set()): string | null => {
  const written = type?.is === 'typeof' || type?.is === 'name' ? type.name : null;
  const answer = written === null ? null : route.tree.names.written(rel, written);
  if (answer?.found.is !== 'declared' || answer.rest.length > 0) return null;
  const { file, name, declarations } = answer.found;
  const key = `${file}\0${name}`;
  if (seen.has(key)) return null;
  seen.add(key);
  if (type?.is === 'name') {
    const alias = declarations.find(item => item.is === 'type');
    return alias?.is === 'type' ? tableOf(route, file, alias.type, seen) : null;
  }
  const table = declarations.find(item => item.is === 'variable');
  const value = table?.is === 'variable' ? table.value : undefined;
  if (value?.is !== 'call' || isSpec(file) || route.ask.slotOf(file) === null) return null;
  const called = calledName(value.of);
  const [rows] = value.args;
  const isEmpty = rows === undefined || (rows.is === 'object' && rows.entries.length === 0 && !rows.spreads);
  return called !== null && !isEmpty && operations(route, file, called, 'defineOperations') ? key : null;
};

/** The canon alias a type names (`OperationRequest`, `OperationReply`) with the table of its argument. */
const reference = (route: Route, type: Written | undefined): { readonly name: string; readonly table: string | null } | null => {
  if (type?.is !== 'name') return null;
  const name = ['OperationRequest', 'OperationReply'].find(wanted => operations(route, route.file.rel, type.name, wanted));
  return name ? { name, table: tableOf(route, route.file.rel, type.args?.[0]) } : null;
};

/** Whether the route takes `OperationRequest<Table>` and answers `OperationReply<Table>` of one declared table. */
const isDeclaredRoute = (route: Route): boolean => {
  const { ask, file, method } = route;
  const request = (method.parameters ?? []).filter(parameter => decoratedBy(ask, file.rel, parameter.decorators, NEST, 'Body'))
    .map(parameter => reference(route, parameter.type)).find(found => found?.name === 'OperationRequest');
  if (!request?.table) return false;
  const reply = reference(route, answered(method.type));
  return reply?.name === 'OperationReply' && request.table === reply.table;
};

/** Whether the capability that declares this `Credential` also declares the `CredentialGuard` that checks it. */
const isGuarded = (route: Route, written: string): boolean => {
  const { ask, tree, file } = route;
  const home = ask.origin(file.rel, written)?.file;
  const owner = home === undefined || home === null ? null : ask.ownerOf(home);
  if (owner === null) return false;
  return [...tree.sources.values()].some(source => !isPackage(source.rel) && ask.ownerOf(source.rel) === owner
    && declaredClasses(source.skeleton).some(({ item }) => item.name === 'CredentialGuard'
      && (item.implements ?? []).some(type => ask.origins(source.rel, type).some(origin => origin.name === 'CanActivate' && origin.module === NEST))));
};

/** `@Credential({ kind: "<literal>" })` of a guarded identity capability, on the route or its controller. */
const hasCredential = (route: Route): boolean => [...route.method.decorators ?? [], ...route.controller.decorators ?? []]
  .some(decorator => isIdentity(route, decorator.name, 'Credential') && Boolean(literalText(option(decorator, 'kind'))) && isGuarded(route, decorator.name));

/** A reason at the route: what makes it a door GraphQL cannot be. */
const isExcused = (route: Route): boolean => {
  const { ask, file, method } = route;
  if (hasCredential(route) || isPublicAsset(route)) return true;
  const inSse = slotName(file) === SSE_SLOT;
  for (const decorator of method.decorators ?? []) {
    if ((inSse && isDecoratorOf(ask, file.rel, decorator, NEST, 'Sse')) || isDecoratorOf(ask, file.rel, decorator, NEST, 'Redirect')) return true;
    const reason = publicReason(route, decorator);
    if (reason !== null && REST_REASONS.includes(reason) && (reason !== 'PodBearer' || readsBearer(route))) return true;
    if (isDecoratorOf(ask, file.rel, decorator, NEST, 'UseInterceptors') && (decorator.args ?? []).some((value) => {
      const called = value.is === 'call' ? calledName(value.of) : null;
      const origin = called === null ? null : ask.origin(file.rel, called);
      return origin?.module === '@nestjs/platform-express' && FILE_INTERCEPTORS.includes(origin.name);
    })) return true;
  }
  return answersBytes(route);
};

interface App { readonly name: string; readonly kind: string; readonly contract?: string; readonly transports?: readonly string[] }

/** Whether `apps/<app>/src/**` reaches a file through itself and the file's feature. */
const reaches = (tree: SideTree, target: string, app: string, feature: string): boolean => {
  const prefix = `apps/${app}/src/`;
  const queue = [...tree.files.keys()].filter(rel => rel.startsWith(prefix));
  const visited = new Set(queue);
  for (let current = queue.shift(); current; current = queue.shift()) {
    for (const link of tree.from.get(current) ?? []) {
      if (!link.runtime) continue;
      if (link.to === target) return true;
      if (visited.has(link.to) || !(link.to.startsWith(prefix) || link.to.startsWith(`src/${feature}/`) || link.to.startsWith(`${feature}/`))) continue;
      visited.add(link.to);
      queue.push(link.to);
    }
  }
  return false;
};

/** An app whose controllers answer operations: an `api` app, or a `server` app with the http or graphql transport. */
const servesOperations = (app: App): boolean => app.kind === 'api' || (app.kind === 'server' && (app.transports ?? []).some(transport => transport === 'http' || transport === 'graphql'));

/** Whether only `contract: "rest"` apps serve this file: its controllers are then its default doors. */
const isServedOnlyByRest = ({ tree }: Judging, rel: string): boolean => {
  const apps = (tree.config.hfs.repo as unknown as { apps: readonly App[] }).apps;
  const http = apps.filter(servesOperations);
  const rest = http.filter(app => app.contract === 'rest');
  if (rest.length === 0) return false;
  if (rest.length === http.length || rest.some(app => rel.startsWith(`apps/${app.name}/src/`))) return true;
  const feature = /^(?:src\/)?(features\/api\/[^/]+)\/transport\/http\//u.exec(rel)?.[1];
  if (!feature) return false;
  return rest.some(app => reaches(tree, rel, app.name, feature)) && !http.some(app => app.contract !== 'rest' && reaches(tree, rel, app.name, feature));
};

const DOOR_MESSAGE = 'This REST route shows none of the reasons a door may not be GraphQL: a route-level probe, auth handshake or signed webhook (`@Public({ reason: PublicReason.X })`), a pod bearer (`@Public({ reason: PublicReason.PodBearer })` on a route that reads `@Headers("authorization")`), a public asset (`@Public({ reason: PublicReason.PublicAsset })` on the route or controller of a `@Get`/`@Head` route with no body, no `Authorization` or cookie read and no `CommandBus`/`EventBus` injected), a byte transfer, an OAuth redirect, an event stream (`@Sse` in the sse slot of a realtime channel) or a declared public v1 operation table. A plain JSON read belongs in the GraphQL schema, where the client already is.';
const TABLE_MESSAGE = 'This REST route is absent from the app\'s defineOperations table. Serve public v1 JSON through @Body() request: OperationRequest<Table> and Promise<OperationReply<Table>> of the same declared table; otherwise expose it through GraphQL.';

const restDoors: TreeRule = {
  codes: ['BE_REST_DOOR_EVIDENCE', 'BE_REST_ROUTE_UNDECLARED'], sides: ['be'],
  judge(judging) {
    const { ask, tree } = judging;
    for (const file of tree.sources.values()) {
      const slot = slotName(file);
      const inTransport = slot !== null && (slot.startsWith('be.transport.') || KIND_DOOR_SLOTS.includes(slot));
      let isRest: boolean | undefined;
      for (const { item: controller, declaration } of declaredClasses(file.skeleton)) {
        if (!decoratedBy(ask, file.rel, controller.decorators, NEST, 'Controller')) continue;
        for (const method of controller.members) {
          if (method.form !== 'method' || !method.body || method.static) continue;
          const found = (method.decorators ?? []).find(decorator => isDecoratorOf(ask, file.rel, decorator, NEST, ROUTES));
          if (!found) continue;
          if ((isRest ??= isServedOnlyByRest(judging, file.rel))) continue;
          const route: Route = { ask, tree, file, controller, method };
          if (isExcused(route) || isDeclaredRoute(route)) continue;
          if (declaration.is === 'class') judging.report('BE_REST_DOOR_EVIDENCE', file.rel, found.at, DOOR_MESSAGE);
          if (inTransport) judging.report('BE_REST_ROUTE_UNDECLARED', file.rel, method.at, TABLE_MESSAGE);
        }
      }
    }
  },
};

export const DOOR_REST_RULES: readonly TreeRule[] = [restDoors];
