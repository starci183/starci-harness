// proves: HFS_CONTRACT_SNAPSHOT_DRIFT
// proves: HFS_CONTRACT_SNAPSHOT_DRIFT
import test from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openHfs } from '../runtime/scripts/hfs/slots.mjs';
import { contractEmitFindings, contractFindings } from '../runtime/scripts/hfs/rules/contract.mjs';

const SNAPSHOT = 'contracts/api/schema.graphql';
const TRANSPORT = 'src/features/api/orders/transport/graphql/orders-graphql.module.ts';

function contractInput(t: TestContext, withSnapshot: boolean) {
  const appRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-direct-contract-'));
  t.after(() => fs.rmSync(appRoot, { recursive: true, force: true }));
  const repoRoot = path.join(appRoot, 'be');
  fs.writeFileSync(path.join(appRoot, 'hfs.json'), JSON.stringify({
    hfs: 3, kind: 'app', project: 'proof', sides: {
      be: { apps: [{ name: 'api', kind: 'api' }], optionalSlots: ['be.contract.graphql'] },
      fe: { apps: [{ name: 'web', kind: 'next' }], reads: ['be/contracts/'] },
    },
  }));
  const contents: Array<[string, string]> = [
    ['apps/api/src/app.module.ts', "import { GraphqlModule } from '@modules/platform/graphql';\nexport const modules = [GraphqlModule];\n"],
    [TRANSPORT, 'export class OrdersGraphqlModule {}\n'],
  ];
  if (withSnapshot) contents.push([SNAPSHOT, 'type Query {\n  ping: String\n}\n']);
  for (const [file, text] of contents) {
    const target = path.join(repoRoot, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, text);
  }
  const resolver = openHfs({ repoRoot });
  return { repoRoot, files: contents.map(([file]) => file), repo: resolver.repo, resolver };
}

test(`invalid: a GraphQL app missing its committed snapshot is refused`, t => {
  const input = contractInput(t, false);
  assert.deepEqual(contractFindings(input).map(item => item.code), ['HFS_CONTRACT_SNAPSHOT_DRIFT']);
});

test(`valid: a GraphQL app with its committed snapshot passes`, t => {
  const input = contractInput(t, true);
  assert.deepEqual(contractFindings(input), []);
  assert.equal(contractFindings(input).some(item => item.code === 'HFS_CONTRACT_SNAPSHOT_DRIFT'), false);
});

const rootModule = 'apps/api/src/app.module.ts';
const platform = 'src/modules/platform/graphql';
const group = 'apps/api/src/group.ts';
const compose = (imports: string): string => '@Module({ imports: [' + imports + '] }) export class AppModule {}';

function missingWithoutSlot(t: TestContext, source: string, more: Record<string, string> = {}) {
  const input = contractInput(t, false);
  const contents = { [rootModule]: source, ...more };
  for (const [file, body] of Object.entries(contents)) {
    const target = path.join(input.repoRoot, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, body);
  }
  return contractFindings({ ...input, files: Object.keys(contents) });
}

test('valid: a bounded JSON decorator is not registration, even when its barrel also exports the server', t => {
  const source = "import { MaxJsonBytes as Bytes } from '@modules/platform/graphql'; class Body { @Bytes(4096) value: object } " + compose('');
  assert.deepEqual(missingWithoutSlot(t, source, {
    [platform + '/index.ts']: "export { GraphqlModule } from './graphql.module'; export { MaxJsonBytes } from './field';",
    [platform + '/graphql.module.ts']: "import { GraphQLModule } from '@nestjs/graphql'; @Module({imports:[GraphQLModule.forRoot({})]}) export class GraphqlModule {}",
    [platform + '/field.ts']: 'export const MaxJsonBytes = () => () => {};',
  }), []);
});

test('valid: unused, type-only and non-registration references do not open a transport', t => {
  for (const source of [
    "import { GraphqlModule } from '@modules/platform/graphql'; " + compose(''),
    "import type { GraphqlModule } from '@modules/platform/graphql'; type T = GraphqlModule;",
    "import { type GraphqlModule } from '@modules/platform/graphql'; type T = GraphqlModule;",
    "import { GraphqlModule } from '@modules/platform/graphql'; @Module({providers: [GraphqlModule]}) export class AppModule {}",
    "import { GraphqlModule } from '@modules/platform/graphql'; @Module({imports: [GraphqlModule]}) class TestingOnly {} " + compose(''),
  ]) assert.deepEqual(missingWithoutSlot(t, source), [], source);
});

test('only the selected transport of a shared feature barrel belongs to this server', t => {
  const route = 'src/features/api/orders/index.ts';
  const more = {
    [route]: "export { OrdersGraphqlModule } from './transport/graphql/orders-graphql.module'; export { OrdersHttpModule } from './http';",
    [TRANSPORT]: 'export class OrdersGraphqlModule {}',
    'src/features/api/orders/http.ts': 'export class OrdersHttpModule {}',
  };
  const selected = (name: string) => missingWithoutSlot(t, "import { assemble as group } from './group'; " + compose('...group()'), {
    ...more, [group]: 'import { ' + name + ' as Selected } from "@features/api/orders"; export const assemble = () => [Selected.register({})];',
  });
  assert.deepEqual(selected('OrdersHttpModule'), []);
  assert.deepEqual(selected('OrdersGraphqlModule').map(hit => hit.path), [SNAPSHOT]);
});

test('invalid: nested, renamed, namespaced and re-exported registrations still require the schema', t => {
  const server = "import { GraphqlModule as Server } from '@modules/platform/graphql'; ";
  const source = "import { modules } from './group.js'; " + compose('...modules()');
  for (const [entry, files] of [
    [server + compose('Server'), {}],
    [server + 'export const modules = [Server.register({})];', {}],
    ["import * as graph from '@modules/platform/graphql'; " + compose('graph.GraphqlModule.registerAsync({})'), {}],
    ["import { GraphQLModule as Server } from '@nestjs/graphql'; " + compose('Server.forRootAsync({})'), {}],
    [source, { [group]: server + 'const Alias = Server; export const modules = () => [Alias.register({})];' }],
    [source, { [group]: "import { Door } from './nested'; export function modules() { return [Door]; }", 'apps/api/src/nested.ts': server + '@Module({imports:[Server.register({})]}) export class Door {}' }],
    [source, { [group]: "export { installed as modules } from './doors';", 'apps/api/src/doors/index.ts': server + 'export const installed = () => [Server.register({})];' }],
    ["import { Api } from './group'; " + compose('Api.register({})'), { [group]: "export { GraphqlModule as Api } from '@modules/platform/graphql'" }],
    ["import { GraphqlModule } from './group'; " + compose('GraphqlModule'), { [group]: "export * from './other';", 'apps/api/src/other.ts': "export * from './group'; export * from '@modules/platform/graphql';" }],
    [server + '@Module({}) export class AppModule { static register() { const imports = [Server.register({})]; return {module:AppModule,imports}; } }', {}],
  ] as Array<[string, Record<string, string>]>) assert.deepEqual(missingWithoutSlot(t, entry, files).map(hit => hit.path), [SNAPSHOT], entry);
});

test('invalid: a transport explicitly bound to the app requires a snapshot even without an import', t => {
  const input = contractInput(t, false);
  const resolver = { ...input.resolver, classifyPath: (file: string) => file === TRANSPORT ? { slot: 'be.transport.graphql', bindings: { app: 'api' } } : null };
  assert.deepEqual(contractFindings({ ...input, files: [TRANSPORT], resolver }).map(hit => hit.path), [SNAPSHOT]);
});

test('invalid: an unreadable or malformed tracked composition is not a clean negative', t => {
  const source = "import { modules } from './group'; " + compose('...modules()');
  for (const body of ['\0', 'export const modules = [']) {
    const findings = missingWithoutSlot(t, source, { [group]: body });
    assert.deepEqual(findings.map(hit => [hit.code, hit.path]), [['HFS_CONTRACT_SNAPSHOT_DRIFT', group]]);
  }
});
test('invalid: an unresolved local or computed module in the import list needs review', t => {
  for (const source of [
    "import { Missing } from './missing'; " + compose('Missing.register({})'),
    compose('import(name).then(m => m.Feature)'),
    "const x = y.member; const y = x.member; " + compose('x'),
  ]) assert.deepEqual(missingWithoutSlot(t, source).map(hit => hit.path), [rootModule], source);
});

test('valid: a missing provider implementation is not a schema registration', t => {
  const source = "import { Service } from './service'; @Module({providers: [Service]}) export class AppModule {}";
  assert.deepEqual(missingWithoutSlot(t, source), []);
});

test('invalid: the full check still reports an emitter that cannot verify the contract', t => {
  const input = contractInput(t, true);
  const result = contractEmitFindings({ ...input, emit: () => { throw new Error('cannot compose'); } });
  assert.deepEqual(result.findings.map(hit => [hit.code, hit['drift']]), [['HFS_CONTRACT_SNAPSHOT_DRIFT', 'emit-failed']]);
});
