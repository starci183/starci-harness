/** The rest contract option: hfs.json `contract`, the emitted OpenAPI document and its drift (`contract-snapshot-drift`), its shape (`be-rest-operation-id`), its additive evolution (`be-contract-breaking`) and the GraphQL doors a rest back end refuses (`be-rest-door-evidence`). */
// proves: BE_REST_OPERATION_ID
// proves: BE_REST_OPERATION_ID
import test from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { emitContracts } from '../emit/contracts.mjs';
import { contractEmitFindings } from '../runtime/scripts/hfs/rules/contract.mjs';
import { restBreakingChanges, restContractFindings, restContractProblems } from '../runtime/scripts/hfs/rules/rest-contract.mjs';
import { contractOf } from '../runtime/scripts/hfs/contract-kind.mjs';
import { HfsSlotsError, loadSlotManifest, resolveRepoDeclaration } from '../runtime/scripts/hfs/slots.mjs';

// reason: OpenAPI documents are JSON trees whose members the assertions judge.
type Json = any;
const require = createRequire(import.meta.url);

function fixture(t: TestContext, files: Record<string, string>) {
  const parent = fs.realpathSync(os.tmpdir());
  const root = fs.mkdtempSync(path.join(parent, 'starci-rest-contract-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const put = (relative: string, text: string) => {
    const file = path.join(root, relative);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  };
  for (const [file, text] of Object.entries(files)) put(file, text);
  for (const name of ['typescript', '@nestjs/common', '@nestjs/core', '@nestjs/swagger', 'reflect-metadata']) put(`node_modules/${name}/package.json`, JSON.stringify({ name, main: require.resolve(name) }));
  return { root, put };
}

const HEAD = `import { DocumentBuilder } from '@nestjs/swagger';
export const OPENAPI = new DocumentBuilder().setTitle('crm').setVersion('1.0.0').addBearerAuth().build();`;
const DTOS = `import { ApiProperty } from '@nestjs/swagger';
export class ErrorDto { @ApiProperty() code!: string; @ApiProperty() message!: string; }
export class ItemDto { @ApiProperty() id!: string; @ApiProperty() name!: string; }
export class ItemPageDto { @ApiProperty({ type: [ItemDto] }) items!: ItemDto[]; @ApiProperty({ nullable: true, type: String }) nextCursor!: string | null; }
export class CreateItemDto { @ApiProperty() name!: string; }`;
const CONTROLLER = `import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiDefaultResponse, ApiOkResponse, ApiOperation, ApiQuery } from '@nestjs/swagger';
import { CreateItemDto, ErrorDto, ItemDto, ItemPageDto } from './items.dto';
@ApiBearerAuth() @ApiDefaultResponse({ type: ErrorDto }) @Controller('items')
export class ItemsController {
  @ApiOperation({ operationId: 'items.list' }) @ApiQuery({ name: 'cursor', required: false }) @ApiQuery({ name: 'limit', required: false }) @ApiOkResponse({ type: ItemPageDto })
  @Get() list(@Query('cursor') cursor?: string, @Query('limit') limit?: string): ItemPageDto { return { items: [], nextCursor: cursor ?? limit ?? null }; }
  @ApiOperation({ operationId: 'items.create' }) @ApiOkResponse({ type: ItemDto })
  @Post() create(@Body() body: CreateItemDto): ItemDto { return { id: '1', name: body.name }; }
}`;
const MODULE = `import { Module } from '@nestjs/common'; import { ItemsController } from './items.controller'; @Module({ controllers: [ItemsController] }) export class AppModule {}`;
const REST = { apps: [{ name: 'api', kind: 'api', contract: 'rest' }] };

function restApp(t: TestContext) {
  return fixture(t, {
    'package.json': '{}',
    'tsconfig.json': JSON.stringify({ compilerOptions: { strict: true, target: 'ES2022', module: 'commonjs', experimentalDecorators: true, emitDecoratorMetadata: true } }),
    'apps/api/src/app.module.ts': MODULE,
    'apps/api/src/openapi.ts': HEAD,
    'apps/api/src/items.controller.ts': CONTROLLER,
    'apps/api/src/items.dto.ts': DTOS,
  });
}

test('hfs.json contract: graphql is the default, rest is declared by an api app of be only, and multi-app backends may mix graphql and rest apps', () => {
  const manifest = loadSlotManifest();
  const declare = (be: Json, fe: Json = { apps: [{ name: 'web', kind: 'next' }] }) => resolveRepoDeclaration(manifest, { hfs: 3, kind: 'app', project: 'shop', sides: { be, fe } });
  assert.equal(contractOf(declare({ apps: [{ name: 'api', kind: 'api' }] }).sides!.be.apps[0]), 'graphql');
  assert.deepEqual(declare({ apps: [{ name: 'api', kind: 'api' }] }).sides!.be.apps[0], { name: 'api', kind: 'api' }, 'a graphql app resolves exactly as before');
  assert.equal(contractOf(declare(REST).sides!.be.apps[0]), 'rest');
  const mixed = declare({ apps: [{ name: 'api', kind: 'api', contract: 'rest' }, { name: 'admin', kind: 'api' }] }).sides!.be.apps;
  assert.equal(contractOf(mixed[0]), 'rest');
  assert.equal(contractOf(mixed[1]), 'graphql');
  const refused = (be: Json, fe?: Json) => assert.throws(() => declare(be, fe), (error: unknown) => error instanceof HfsSlotsError && error.code === 'HFS_DECLARATION_INVALID');
  refused({ apps: [{ name: 'api', kind: 'api', contract: 'soap' }] });
  refused({ apps: [{ name: 'cli', kind: 'cli', contract: 'rest' }] });
  refused({ apps: [{ name: 'api', kind: 'api' }] }, { apps: [{ name: 'web', kind: 'next', contract: 'rest' }] });
});

test('starci app emit writes the OpenAPI document of a rest app from its controllers and head, and `contract-snapshot-drift` judges it fresh, then stale', t => {
  const { root, put } = restApp(t);
  const emitted = emitContracts({ repoRoot: root, declaration: REST });
  assert.deepEqual(emitted.written, ['contracts/api/openapi.json']);
  const doc: Json = JSON.parse(fs.readFileSync(path.join(root, 'contracts/api/openapi.json'), 'utf8'));
  assert.equal(doc.info.version, '1.0.0');
  assert.equal(doc.paths['/items'].get.operationId, 'items.list');
  assert.deepEqual(restContractProblems(doc), [], 'the emitted document of the fixture app keeps every `be-rest-operation-id` law');
  const repo = { profile: 'be', apps: REST.apps } as Json;
  const files = ['contracts/api/openapi.json'];
  const fresh = contractEmitFindings({ repoRoot: root, files, repo, emit: emitContracts });
  assert.deepEqual(fresh.findings, []);
  assert.deepEqual(fresh.apps.map((entry: Json) => [entry.artifact, entry.status]), [['schema.graphql', 'none'], ['openapi.json', 'fresh']]);
  put('apps/api/src/items.controller.ts', CONTROLLER.replace("'items.create'", "'items.add'"));
  const stale = contractEmitFindings({ repoRoot: root, files, repo, emit: emitContracts });
  assert.deepEqual(stale.findings.map((finding: Json) => [finding.code, finding.drift]), [['HFS_CONTRACT_SNAPSHOT_DRIFT', 'stale']]);
  console.log(`fail fixture \`contract-snapshot-drift\`: ${stale.findings[0]?.message}`);
});

const OK: Json = {
  openapi: '3.0.0', info: { title: 'crm', version: '1.0.0' }, security: [],
  components: {
    securitySchemes: { bearer: { type: 'http', scheme: 'bearer' } },
    schemas: {
      Error: { type: 'object', required: ['code', 'message'], properties: { code: { type: 'string' }, message: { type: 'string' } } },
      Item: { type: 'object', required: ['id'], properties: { id: { type: 'string' }, name: { type: 'string' } } },
      ItemPage: { type: 'object', properties: { items: { type: 'array', items: { $ref: '#/components/schemas/Item' } }, nextCursor: { type: 'string', nullable: true } } },
      CreateItem: { type: 'object', required: ['name'], properties: { name: { type: 'string' } } },
    },
  },
  paths: {
    '/items': {
      get: {
        operationId: 'items.list', security: [{ bearer: [] }],
        parameters: [{ in: 'query', name: 'cursor', required: false, schema: { type: 'string' } }, { in: 'query', name: 'limit', required: false, schema: { type: 'number' } }],
        responses: { 200: { content: { 'application/json': { schema: { $ref: '#/components/schemas/ItemPage' } } } }, default: { content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } } },
      },
      post: {
        operationId: 'items.create', security: [{ bearer: [] }],
        requestBody: { content: { 'application/json': { schema: { $ref: '#/components/schemas/CreateItem' } } } },
        responses: { 201: { content: { 'application/json': { schema: { $ref: '#/components/schemas/Item' } } } }, default: { content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } } },
      },
    },
    '/health': { get: { operationId: 'health.live', security: [], 'x-public-reason': 'probe', responses: { 204: {}, default: { content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } } } } },
  },
};
const clone = (): Json => structuredClone(OK);

test('`be-rest-operation-id`: a stable, typed, secured, paged document passes; each law fails on its own fixture', () => {
  assert.deepEqual(restContractProblems(OK), []);
  const cases: Array<[string, (doc: Json) => void]> = [
    ['BE_REST_OPERATION_ID', (doc) => { doc.paths['/items'].get.operationId = 'ItemsController_list'; }],
    ['BE_REST_OPERATION_ID', (doc) => { doc.paths['/items'].post.operationId = 'items.list'; }],
    ['BE_REST_UNTYPED', (doc) => { doc.paths['/items'].post.requestBody.content['application/json'].schema = { type: 'object' }; }],
    ['BE_REST_UNTYPED', (doc) => { doc.paths['/items'].post.responses[201] = { description: '' }; }],
    ['BE_REST_ERROR_SHAPE', (doc) => { doc.components.schemas.Error.required = ['code']; }],
    ['BE_REST_ERROR_SHAPE', (doc) => { doc.paths['/items'].post.responses.default.content['application/json'].schema = { $ref: '#/components/schemas/Item' }; }],
    ['BE_REST_ERROR_SHAPE', (doc) => { delete doc.paths['/items'].post.responses.default; }],
    ['BE_REST_SECURITY', (doc) => { delete doc.components.securitySchemes; }],
    ['BE_REST_SECURITY', (doc) => { delete doc.paths['/health'].get['x-public-reason']; }],
    ['BE_REST_SECURITY', (doc) => { delete doc.paths['/items'].get.security; delete doc.security; }],
  ];
  for (const [code, mutate] of cases) {
    const doc = clone();
    mutate(doc);
    const problems = restContractProblems(doc);
    assert.deepEqual([...new Set(problems.map(([found]) => found))], [code], `${code}: ${JSON.stringify(problems)}`);
    console.log(`fail fixture ${code}: ${problems[0]![1]}`);
  }
});

test('`be-contract-breaking`: a REST contract changes additively against its pin, or raises the major of info.version', () => {
  assert.deepEqual(restBreakingChanges(OK, OK), []);
  const added = clone();
  added.paths['/items/{id}'] = { get: { operationId: 'items.read', responses: {} } };
  added.components.schemas.Item.properties.email = { type: 'string' };
  assert.deepEqual(restBreakingChanges(OK, added), [], 'a new operation and a new answer field are additive');
  const broken = clone();
  delete broken.paths['/health'];
  broken.paths['/items'].get.operationId = 'items.all';
  broken.paths['/items'].get.parameters.push({ in: 'query', name: 'owner', required: true, schema: { type: 'string' } });
  broken.components.schemas.CreateItem.required = ['name', 'phone'];
  delete broken.components.schemas.Item.properties.name;
  const changes = restBreakingChanges(OK, broken);
  assert.deepEqual(changes, [
    'GET /items is renamed from items.list to items.all',
    'GET /items adds the required parameter query:owner',
    'POST /items requires the new body field phone',
    'POST /items 201 drops the field name',
    'GET /health (health.live) is removed',
  ]);
  for (const change of changes) console.log(`fail fixture BE_CONTRACT_BREAKING: ${change}`);
  broken.info.version = '2.0.0';
  assert.deepEqual(restBreakingChanges(OK, broken), [], 'a major raise publishes the break');
});

test('restContractFindings reads the committed snapshot and pin of each rest app and refuses GraphQL doors in a rest back end (`be-rest-door-evidence`)', t => {
  const { root, put } = fixture(t, {});
  put('contracts/api/openapi.json', JSON.stringify(OK));
  const pinned = clone();
  pinned.paths['/gone'] = { get: { operationId: 'gone.read', responses: {} } };
  put('contracts/api/openapi.pin.json', JSON.stringify(pinned));
  const files = ['contracts/api/openapi.json', 'contracts/api/openapi.pin.json', 'src/features/api/items/transport/graphql/items.resolver.ts', 'src/modules/platform/graphql/graphql.module.ts'];
  const rest = restContractFindings({ repoRoot: root, repo: { profile: 'be', apps: REST.apps } as Json, files });
  assert.deepEqual(rest.map((finding: Json) => [finding.code, finding.path]), [
    ['BE_REST_APP_GRAPHQL', 'src/features/api/items/transport/graphql/items.resolver.ts'],
    ['BE_REST_APP_GRAPHQL', 'src/modules/platform/graphql/graphql.module.ts'],
    ['BE_CONTRACT_BREAKING', 'contracts/api/openapi.json'],
  ]);
  for (const finding of rest) console.log(`fail fixture ${finding.code}: ${finding.message}`);
  assert.deepEqual(restContractFindings({ repoRoot: root, repo: { profile: 'be', apps: [{ name: 'api', kind: 'api' }] } as Json, files }), [], 'a graphql back end is not judged');
});

test('the REST emit never writes wrong paths: a literal global prefix is applied, any other prefix and RouterModule are refused, a dynamic module\'s controllers are read', t => {
  const emitted = (root: string) => JSON.parse(fs.readFileSync(path.join(root, 'contracts/api/openapi.json'), 'utf8')) as Json;
  const prefixed = restApp(t);
  prefixed.put('apps/api/src/main.ts', `import { NestFactory } from '@nestjs/core'; import { AppModule } from './app.module'; const app = await NestFactory.create(AppModule); app.setGlobalPrefix('api');`);
  emitContracts({ repoRoot: prefixed.root, declaration: REST });
  assert.deepEqual(Object.keys(emitted(prefixed.root).paths), ['/api/items']);
  const computed = restApp(t);
  computed.put('apps/api/src/main.ts', `const app: any = null; const prefix = process.env['PREFIX'] ?? 'api'; app.setGlobalPrefix(prefix);`);
  assert.throws(() => emitContracts({ repoRoot: computed.root, declaration: REST }), (error: Error) => { console.log(`fail fixture emit (prefix): ${error.message.split('\n')[0]}`); return /not one string literal/.test(error.message); });
  const routed = restApp(t);
  routed.put('apps/api/src/app.module.ts', `import { Module } from '@nestjs/common'; import { RouterModule } from '@nestjs/core'; import { ItemsController } from './items.controller';
@Module({ controllers: [ItemsController] }) export class ItemsModule {}
@Module({ imports: [ItemsModule, RouterModule.register([{ path: 'crm', module: ItemsModule }])] }) export class AppModule {}`);
  assert.throws(() => emitContracts({ repoRoot: routed.root, declaration: REST }), (error: Error) => { console.log(`fail fixture emit (RouterModule): ${error.message.split('\n')[0]}`); return /RouterModule/.test(error.message); });
  const dynamic = restApp(t);
  dynamic.put('apps/api/src/app.module.ts', `import { Module } from '@nestjs/common'; import { ItemsController } from './items.controller';
@Module({}) export class ItemsModule { static register() { return { module: ItemsModule, controllers: [ItemsController] }; } }
@Module({ imports: [ItemsModule.register()] }) export class AppModule {}`);
  emitContracts({ repoRoot: dynamic.root, declaration: REST });
  assert.deepEqual(Object.keys(emitted(dynamic.root).paths), ['/items']);
});

const BINARY: Json = { type: 'string', format: 'binary' };
const ITEM: Json = { $ref: '#/components/schemas/Item' };
/** OK with the 201 of POST /items declaring exactly `content`. */
const answering = (content: Json): Json => {
  const doc = clone();
  doc.paths['/items'].post.responses[201] = content === undefined ? { description: '' } : { description: '', content };
  return doc;
};

test('`be-rest-operation-id`: a 2xx answer is typed when each media type it declares is typed: JSON by a named schema, a file by the binary schema, an event stream as text', () => {
  const typed: Json[] = [
    { 'image/png': { schema: BINARY } },
    { 'image/png': { schema: BINARY }, 'image/jpeg': { schema: BINARY } },
    { 'text/csv; charset=utf-8': { schema: BINARY } },
    { 'application/problem+json': { schema: ITEM } },
    { 'application/json': { schema: ITEM }, 'application/pdf': { schema: BINARY } },
    { 'text/event-stream': { schema: { type: 'string' } } },
  ];
  for (const content of typed) assert.deepEqual(restContractProblems(answering(content)), [], JSON.stringify(content));
  const refused: Json[] = [
    undefined,
    {},
    { '*/*': { schema: BINARY } },
    { 'text/event-stream': { schema: BINARY } },
    { 'text/event-stream': {} },
    { 'image/*': { schema: BINARY } },
    { 'application/*+json': { schema: ITEM } },
    { 'image/png': {} },
    { 'image/png': { schema: { $ref: '#/components/schemas/StreamableFile' } } },
    { 'text/csv': { schema: { type: 'string' } } },
    { 'application/json': { schema: BINARY } },
    { 'application/json': { schema: { type: 'object' } }, 'application/pdf': { schema: BINARY } },
    { 'application/hal+json': { schema: { type: 'object' } } },
    { 'application/json': { schema: ITEM }, 'application/pdf': {} },
  ];
  for (const content of refused) {
    const problems = restContractProblems(answering(content));
    assert.deepEqual(problems.map(([code]) => code), ['BE_REST_UNTYPED'], `${JSON.stringify(content)}: ${JSON.stringify(problems)}`);
    console.log(`fail fixture BE_REST_UNTYPED: ${problems[0]![1]}`);
  }
});

test('`be-rest-operation-id`: no door takes a multipart upload, so a multipart request body stays refused (`be-upload-buffered`)', () => {
  const doc = clone();
  doc.paths['/items'].post.requestBody = { content: { 'multipart/form-data': { schema: { type: 'object', properties: { file: BINARY } } } } };
  assert.deepEqual(restContractProblems(doc).map(([code]) => code), ['BE_REST_UNTYPED']);
});

test('`be-contract-breaking`: a media type a pinned 2xx answer declared is not removed', () => {
  const pinned = answering({ 'image/png': { schema: BINARY }, 'image/jpeg': { schema: BINARY } });
  assert.deepEqual(restBreakingChanges(pinned, answering({ 'image/png': { schema: BINARY }, 'image/jpeg': { schema: BINARY }, 'image/webp': { schema: BINARY } })), [], 'a new media type is additive');
  assert.deepEqual(restBreakingChanges(pinned, answering({ 'image/png': { schema: BINARY } })), ['POST /items 201 drops the media type image/jpeg']);
  assert.deepEqual(restBreakingChanges(pinned, answering(undefined)), ['POST /items 201 drops the media type image/png', 'POST /items 201 drops the media type image/jpeg']);
  assert.deepEqual(restBreakingChanges(OK, answering({ 'text/csv': { schema: BINARY } })), ['POST /items 201 drops the media type application/json']);
  const problem = answering({ 'application/problem+json': { schema: ITEM } });
  const poorer = structuredClone(problem);
  poorer.components.schemas.Item.properties = { id: { type: 'string' } };
  assert.deepEqual(restBreakingChanges(problem, poorer).filter((change) => change.startsWith('POST')), ['POST /items 201 drops the field name'], 'the fields of a +json answer are compared too');
  const raised = answering(undefined);
  raised.info.version = '2.0.0';
  assert.deepEqual(restBreakingChanges(pinned, raised), [], 'a major raise publishes the break');
});
