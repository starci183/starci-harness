// proves: BE_REST_DOOR_EVIDENCE
// proves: BE_REST_ROUTE_UNDECLARED
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { archFixture, runArch, writeFiles, type AppEntry, type FileMap } from '../../../../test/helpers/hfs-arch-fixture.mjs';
import { residentCheck } from '../../../../src/main.mjs';

const DOOR = 'BE_REST_DOOR_EVIDENCE';
const TABLE_CODE = 'BE_REST_ROUTE_UNDECLARED';

const tsconfig = JSON.stringify({
  compilerOptions: { target: 'ES2022', module: 'ESNext', moduleResolution: 'Bundler', strict: true, noEmit: true, experimentalDecorators: true, skipLibCheck: true, types: [], paths: { '@modules/*': ['./src/modules/*'] } },
  include: ['src/**/*', 'apps/**/*'],
});

const BASE: FileMap = {
  'tsconfig.json': tsconfig,
  '../node_modules/@nestjs/common/package.json': JSON.stringify({ name: '@nestjs/common', types: 'index.d.ts' }),
  '../node_modules/@nestjs/common/index.d.ts': 'export interface CanActivate { canActivate(): boolean }\n',
  '../node_modules/@nestjs/cqrs/package.json': JSON.stringify({ name: '@nestjs/cqrs', types: 'index.d.ts' }),
  '../node_modules/@nestjs/cqrs/index.d.ts': 'export declare class CommandBus {}\nexport declare class EventBus {}\nexport declare class QueryBus { execute(q: object): Promise<unknown> }\n',
  'src/modules/domain/identity/index.ts': `export enum PublicReason { Health = "health", AuthHandshake = "auth", SignedWebhook = "signed", PodBearer = "pod", PublicAsset = "asset" }
export const Public = (_o: { reason: PublicReason }): any => () => undefined
export const Credential = (_o: { kind: string; workflow?: string }): any => () => undefined
export * from "./credential.guard"
`,
  'src/modules/domain/identity/credential.guard.ts': 'import type { CanActivate } from "@nestjs/common"\nexport class CredentialGuard implements CanActivate { canActivate() { return true } }\n',
  'src/modules/platform/operations/index.ts': `export interface Contract<I, O> { readonly input?: I; readonly output?: O }
export const query = <I, O>(): Contract<I, O> => ({})
export const defineOperations = <const T,>(entries: T): T => entries
export type OperationRequest<T> = { readonly table?: T }
export type OperationReply<T> = { readonly table?: T }
export class OperationValidationPolicy { constructor(readonly table: object) {} }
`,
  'src/modules/platform/operations/shadow.spec.ts': 'import { defineOperations, query } from "../../../../src"\nexport const SHADOW = defineOperations({ "shadow.purge@1": query<{ readonly id: string }, { readonly ok: boolean }>() })\n',
};

const NEST = 'import { Body, Controller, Delete, Get, Head, Headers, Post, Redirect, Req, Session, Sse, StreamableFile, UseGuards, UseInterceptors } from "@nestjs/common"\n';
const CQRS = 'import { CommandBus, EventBus, QueryBus } from "@nestjs/cqrs"\n';
const ID = 'import { Credential, Public, PublicReason } from "@modules/domain/identity"\n';
const OPS = `${NEST}import { defineOperations, query, OperationValidationPolicy } from "@modules/platform/operations"
import type { OperationReply, OperationRequest } from "@modules/platform/operations"
export const OPERATIONS = defineOperations({ "plan.read@1": query<{ id: string }, { ok: boolean }>() })
export const OTHER = defineOperations({ "plan.other@1": query<{ id: number }, { ok: number }>() })
export type Table = typeof OPERATIONS
`;
const HEAD = `${NEST}${ID}`;
const ASSET = '@Public({ reason: PublicReason.PublicAsset })';
const door = (body: string, head = HEAD, decorators = '') => `${head}${decorators}@Controller("x") export class C { ${body} }\n`;

/** Every canon case of the two rules: the text of one door file and whether the route owes a finding. */
const legal: Record<string, string> = {
  credentialRoute: door('@Credential({ kind: "api-key" }) @Post() earn() { return { ok: true } }'),
  credentialClass: door('@Post("a") a() { return 1 } @Credential({ kind: "run-token", workflow: "x" }) @Post("b") b() { return 1 }', HEAD, '@Credential({ kind: "run-token" }) '),
  credentialAliased: door('@Door({ kind: "tool-token" }) @Post() run() { return 1 }', `${NEST}import { Credential as Door } from "@modules/domain/identity"\n`),
  health: door('@Public({ reason: PublicReason.Health }) @Get() live() { return { ok: true } }'),
  auth: door('@Public({ reason: PublicReason.AuthHandshake }) @Post() auth() { return { ok: true } }'),
  webhook: door('@Public({ reason: PublicReason.SignedWebhook }) @Post() hook() { return { ok: true } }'),
  aliasedPublic: door('@Open({ reason: Reason.Health }) @Get() live() { return 1 }', `${NEST}import { Public as Open, PublicReason as Reason } from "@modules/domain/identity"\n`),
  stream: door('@Get() file() { return new StreamableFile(Buffer.from("")) }'),
  streamAliased: door('@Get() file() { return new Bytes(Buffer.from("")) }', `${NEST}import { StreamableFile as Bytes } from "@nestjs/common"\n`),
  streamLocal: door('@Get() file() { const bytes = new StreamableFile(Buffer.from("")); return bytes }'),
  readStream: door('@Get() file() { return createReadStream("file.bin") }', `${HEAD}import { createReadStream } from "node:fs"\n`),
  readStreamAliased: door('@Get() file() { return read("file.bin") }', `${HEAD}import { createReadStream as read } from "node:fs"\n`),
  redirect: door('@Redirect() @Get() go() { return { url: "/" } }'),
  interceptor: door('@UseInterceptors(FileInterceptor("file")) @Post() up() { return { accepted: true } }', `${HEAD}import { FileInterceptor } from "@nestjs/platform-express"\n`),
  notAController: `${HEAD}export class NotADoor { @Get() list() { return 1 } }\n`,
  podBearer: door('@Post("execute") @Public({ reason: PublicReason.PodBearer }) execute(@Headers("Authorization") authorization: string | undefined) { return { authorization } }'),
  table: door('@Post("operations") async handle(@Body(new OperationValidationPolicy(OPERATIONS)) request: OperationRequest<Table>): Promise<OperationReply<Table>> { return null as never }', OPS),
  tableAliased: `${NEST}import { defineOperations as register, query } from "@modules/platform/operations"
import type { OperationReply, OperationRequest } from "@modules/platform/operations"
const entries = { "plan.read@1": query<{ readonly id: string }, { readonly ok: boolean }>() }; const OPS = register(entries)
@Controller("api/v1") class C { @Post("operations") async handle(@Body() request: OperationRequest<typeof OPS>): Promise<OperationReply<typeof OPS>> { return null as never } }
`,
  assetController: door('constructor(private readonly queryBus: QueryBus) {} @Get("{*path}") @Head("{*path}") file(@Req() request: { headers: { host?: string } }) { return this.queryBus.execute({ host: request.headers.host }) }', `${HEAD}${CQRS}`, `${ASSET} `),
  assetRoute: door(`${ASSET} @Get() file(@Headers("if-none-match") tag: string | undefined) { return tag }`),
  localSse: `import { Controller } from "@nestjs/common"
const Sse = (_path: string): MethodDecorator => () => undefined
@Controller("orders") class C { @Sse("stream") stream() { return [] as never } }
`,
};

const asset = (body: string) => door(body, `${HEAD}${CQRS}`, `${ASSET} `);
const refused: Record<string, string> = {
  plain: door('@Get() list() { return 1 }'),
  unguarded: door('@Post() earn() { return { ok: true } }'),
  otherGuard: `${HEAD}class PlainGuard { canActivate() { return true } }\n@Controller("x") class C { @UseGuards(PlainGuard) @Post() earn() { return 1 } }\n`,
  localCredential: `${NEST}const Credential = (_o: { kind: string }): MethodDecorator => () => undefined\n@Controller("x") class C { @Credential({ kind: "api-key" }) @Post() earn() { return 1 } }\n`,
  computedKind: `${HEAD}const kind = String(1)\n@Controller("x") class C { @Credential({ kind }) @Post() earn() { return 1 } }\n`,
  openReason: door('@Public({ reason: "ToolToken" as never }) @Get() list() { return 1 }'),
  podWithoutBearer: door('@Post("execute") @Public({ reason: PublicReason.PodBearer }) execute() { return 1 }'),
  podOtherHeader: door('@Post("execute") @Public({ reason: PublicReason.PodBearer }) execute(@Headers("origin") origin: string | undefined) { return { origin } }'),
  localReason: `${NEST}import { Public } from "@modules/domain/identity"\nenum PublicReason { PodBearer = "pod-bearer", Health = "h" }\n@Controller("x") class C { @Post() @Public({ reason: PublicReason.PodBearer as never }) execute(@Headers("authorization") a: string) { return a } }\n`,
  unknownReason: door('@Public({ reason: PublicReason.CatalogRead }) @Get() list() { return 1 }'),
  localStream: `import { Controller, Get } from "@nestjs/common"\nclass StreamableFile {}\n@Controller("x") class C { @Get() list() { return new StreamableFile() } }\n`,
  streamMention: door('@Get() list() { const stream = StreamableFile; return { stream: Boolean(stream) } }'),
  streamUnused: door('@Get() list() { new StreamableFile(Buffer.from("")); return { items: [] } }'),
  reasonOnClass: door('@Get() list() { return { items: [] } }', HEAD, '@Public({ reason: PublicReason.Health }) '),
  siblingRoute: door('@Public({ reason: PublicReason.Health }) @Get("live") live() { return { ok: true } } @Get() list() { return { items: [] } }'),
  siblingStream: door('@Get("file") file() { return new StreamableFile(Buffer.from("")) } @Get() list() { return { items: [] } }'),
  reasonInBody: door('@Get() list() { const reason = PublicReason.Health; return { reason } }'),
  otherDecorator: `${HEAD}const Other = (_options: unknown): MethodDecorator => () => undefined\n@Controller("x") class C { @Other({ reason: PublicReason.Health }) @Get() list() { return { items: [] } } }\n`,
  uploadGrant: door('@Post("upload-grant") mintUpload() { return { url: "https://storage.invalid/uploads" } }'),
  plainBody: door('@Post() list(@Body() body: { id: string }) { return body }', OPS),
  tableReply: door('@Post() async handle(@Body() request: OperationRequest<Table>): Promise<{ readonly ok: boolean }> { return { ok: true } }', OPS),
  twoTables: door('@Post() async handle(@Body() request: OperationRequest<Table>): Promise<OperationReply<typeof OTHER>> { return null as never }', OPS),
  noDefine: `${NEST}import { query, type OperationReply, type OperationRequest } from "@modules/platform/operations"
const OPS = { "plan.read@1": query<{ readonly id: string }, { readonly ok: boolean }>() }
@Controller("x") class C { @Post() async handle(@Body() request: OperationRequest<typeof OPS>): Promise<OperationReply<typeof OPS>> { return null as never } }
`,
  ownDefine: `${NEST}import { query, type OperationReply, type OperationRequest } from "@modules/platform/operations"
const defineOperations = <T,>(entries: T): T => entries; const OPS = defineOperations({ "plan.read@1": query<{ readonly id: string }, { readonly ok: boolean }>() })
@Controller("x") class C { @Post() async handle(@Body() request: OperationRequest<typeof OPS>): Promise<OperationReply<typeof OPS>> { return null as never } }
`,
  emptyTable: `${NEST}import { defineOperations, type OperationReply, type OperationRequest } from "@modules/platform/operations"
const OPS = defineOperations({})
@Controller("x") class C { @Post() async handle(@Body() request: OperationRequest<typeof OPS>): Promise<OperationReply<typeof OPS>> { return null as never } }
`,
  specTable: `${NEST}import type { OperationReply, OperationRequest } from "@modules/platform/operations"
import { SHADOW } from "@modules/platform/operations/shadow.spec"
@Controller("x") class C { @Post("purge") async handle(@Body() request: OperationRequest<typeof SHADOW>): Promise<OperationReply<typeof SHADOW>> { return null as never } }
`,
  sseOutsideSlot: door('@Sse("stream") stream() { return [] as never }'),
  assetWrite: asset('@Post() file() { return 1 }'),
  assetDelete: asset('@Get() @Delete() file() { return 1 }'),
  assetBody: asset('@Get() file(@Body() body: unknown) { return body }'),
  assetSession: asset('@Get() file(@Session() session: unknown) { return session }'),
  assetBearer: asset('@Get() file(@Headers("Authorization") bearer: string | undefined) { return bearer }'),
  assetAllHeaders: asset('@Get() file(@Headers() all: Record<string, string>) { return all }'),
  assetCookies: asset('@Get() file(@Req() request: { cookies: Record<string, string> }) { return request.cookies }'),
  assetCookieHeader: asset('@Get() file(@Req() request: { headers: Record<string, string> }) { return request.headers["cookie"] }'),
  assetGetHeader: asset('@Get() file(@Req() request: { get(name: string): string }) { return request.get("authorization") }'),
  assetCommandBus: asset('constructor(private readonly commandBus: CommandBus) {} @Get() file() { return 1 }'),
  assetEventBus: asset('constructor(private readonly events: EventBus) {} @Get() file() { return 1 }'),
  assetLocalReason: `import { Controller, Get } from "@nestjs/common"\nimport { Public } from "@modules/domain/identity"\nenum PublicReason { PublicAsset = "public-asset" }\n@Controller() @Public({ reason: PublicReason.PublicAsset as never }) class C { @Get() file() { return 1 } }\n`,
};

const controllerPath = (name: string) => `src/features/api/${name.toLowerCase()}/transport/http/${name.toLowerCase()}.controller.ts`;
const SSE = 'src/features/realtime/orders/transport/sse/orders.controller.ts';
const SSE_GET = 'src/features/realtime/orders/transport/sse/list.controller.ts';
/** A controller outside every transport slot owes a door reason but no table. */
const OUTSIDE = 'src/features/api/plan/plan.operations.ts';

const app = (t: Parameters<typeof archFixture>[0], files: FileMap, apps?: AppEntry[]) =>
  archFixture(t, { files: { ...BASE, ...files }, declaration: { patterns: ['webhooks', 'realtime'] }, ...(apps ? { apps } : {}) });
const found = (root: string, code: string) => [...new Set(runArch(root).violations.filter((item) => item.ruleId === code).map((item) => item.path as string))].sort();

test('a REST route owes a door reason or a declared table, exactly where the canon rules said so', (t) => {
  const root = app(t, {
    ...Object.fromEntries([...Object.entries(legal), ...Object.entries(refused)].map(([name, text]) => [controllerPath(name), text])),
    [SSE]: `${NEST}import { Sse as Stream } from "@nestjs/common"\n@Controller("orders") class C { @Sse("stream") stream() { return [] as never } @Stream("more") more() { return [] as never } }\n`,
    [SSE_GET]: door('@Get() list() { return 1 }'),
    [OUTSIDE]: door('@Get() list() { return { ok: true } }'),
  });
  const bad = [...Object.keys(refused).map(controllerPath), SSE_GET];
  assert.deepEqual(found(root, DOOR), [...bad, OUTSIDE].sort());
  assert.deepEqual(found(root, TABLE_CODE), bad.sort());
});

test('the finding stands where the canon rule put it: the route decorator, and the method name', (t) => {
  const root = app(t, { [controllerPath('plain')]: `${NEST}@Controller("x")\nexport class C {\n  @Get()\n  list() { return 1 }\n}\n` });
  const at = (code: string) => runArch(root).violations.filter((item) => item.ruleId === code).map((item) => [item.line, item.column]);
  assert.deepEqual(at(DOOR), [[4, 3]]);
  assert.deepEqual(at(TABLE_CODE), [[5, 3]]);
});

const controller = (name: string) => `import { Controller, Get } from "@nestjs/common"\n@Controller("${name}")\nexport class ${name}Controller { @Get() list(): number { return 1 } }\n`;
const module = (name: string) => `import { Module } from "@nestjs/common"\nimport { ${name}Controller } from "./${name.toLowerCase()}.controller"\n@Module({ controllers: [${name}Controller] })\nexport class ${name}HttpModule {}\n`;

test('a rest back end owes neither, and in a mixed one only what a graphql app reaches does', (t) => {
  const rest = app(t, { [controllerPath('orders')]: controller('Orders') }, [{ name: 'api', kind: 'api', contract: 'rest' } as AppEntry, { name: 'cli', kind: 'cli' }]);
  assert.deepEqual([found(rest, DOOR), found(rest, TABLE_CODE)], [[], []]);

  const names = ['Payments', 'Orders', 'Shared'];
  const feature = Object.fromEntries(names.flatMap((name) => {
    const folder = `src/features/api/${name.toLowerCase()}`;
    return [[`${folder}/transport/http/${name.toLowerCase()}.controller.ts`, controller(name)], [`${folder}/transport/http/${name.toLowerCase()}-http.module.ts`, module(name).replace(`./${name.toLowerCase()}`, `./${name.toLowerCase()}`)], [`${folder}/index.ts`, `export { ${name}HttpModule } from "./transport/http/${name.toLowerCase()}-http.module"\n`]];
  }));
  const imports = (list: string[]) => `${list.map((name) => `import { ${name}HttpModule } from "../../../src/features/api/${name.toLowerCase()}"`).join('\n')}\nimport { Module } from "@nestjs/common"\n@Module({ imports: [${list.map((name) => `${name}HttpModule`).join(', ')}] })\nexport class AppModule {}\n`;
  const local = 'apps/payments-api/src/health.controller.ts';
  const mixed = app(t, {
    ...feature, [local]: controller('AppLocal'),
    'apps/payments-api/src/main.ts': 'void 0;\n', 'apps/payments-api/src/app.module.ts': imports(['Payments', 'Shared']),
    'apps/graphql-api/src/app.module.ts': imports(['Orders', 'Shared']),
  }, [{ name: 'graphql-api', kind: 'api', contract: 'graphql' } as AppEntry, { name: 'payments-api', kind: 'api', contract: 'rest' } as AppEntry]);
  const reached = ['orders', 'shared'].map((name) => `src/features/api/${name}/transport/http/${name}.controller.ts`);
  assert.deepEqual(found(mixed, DOOR), reached);
  assert.deepEqual(found(mixed, TABLE_CODE), reached);
});

test('a server app that only takes webhooks is no HTTP app beside a rest contract', (t) => {
  const file = 'src/features/api/x/transport/http/x.controller.ts';
  const root = app(t, { [file]: door('@Get() list() { return 1 }') }, [{ name: 'api', kind: 'api', contract: 'rest' }, { name: 'hooks', kind: 'server', transports: ['webhooks'] }] as unknown as AppEntry[]);
  assert.deepEqual([found(root, DOOR), found(root, TABLE_CODE)], [[], []]);
});

test('a root package controller owes a door reason, and a named file is judged as the whole gate does', async (t) => {
  const named = controllerPath('table');
  const bad = controllerPath('plain');
  const side = app(t, { [named]: legal.table as string, [bad]: refused.plain as string, [controllerPath('credential')]: legal.credentialRoute as string });
  const root = path.dirname(side);
  const compiler = createRequire(import.meta.url).resolve('typescript');
  writeFiles(root, {
    'package.json': JSON.stringify({ name: 'fixture', private: true, workspaces: ['packages/*'] }),
    'packages/tools/package.json': JSON.stringify({ name: '@fixture/tools' }),
    'packages/tools/src/probe.controller.ts': controller('Probe'),
    '.gitignore': 'node_modules\n',
    'node_modules/typescript/package.json': JSON.stringify({ name: 'typescript', version: '5.9.3', main: 'index.js' }),
    'node_modules/typescript/index.js': `module.exports = require(${JSON.stringify(compiler)});\n`,
  });
  execFileSync('git', ['add', '-A'], { cwd: root });
  const tracked = execFileSync('git', ['ls-files'], { cwd: root, encoding: 'utf8' }).split('\n').filter(Boolean);
  assert.deepEqual(found(side, DOOR), ['../packages/tools/src/probe.controller.ts', bad].sort());
  assert.deepEqual(found(side, TABLE_CODE), [bad]);
  const codes = async (file: string) => (await residentCheck(root, 'hfs', [file], tracked)).findings.map((item) => item.code).filter((code) => code === DOOR || code === TABLE_CODE).sort();
  assert.deepEqual(await codes(`be/${named}`), []);
  assert.deepEqual(await codes(`be/${controllerPath('credential')}`), []);
  assert.deepEqual(await codes(`be/${bad}`), [DOOR, TABLE_CODE]);
  assert.deepEqual(await codes('packages/tools/src/probe.controller.ts'), [DOOR]);
});
