import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { judged, said } from '../../../../../../../test/helpers/tree-fixture.mjs';
import type { FileMap } from '../../../../../../../test/helpers/side-fixture.mjs';
import { TEST_WORLD_RULES } from './be-contracts-world.mjs';

const WORLD = 'src/tests/world';
const CONFIG = `${WORLD}/test-world.config.ts`;
const STACK: FileMap = {
  '../.starcistacks/application-stacks.yaml': 'environments:\n  dev/app:\n    composeFiles: [compose.yaml]\n',
  '../.starcistacks/dev/app/compose.yaml': 'services:\n  postgresql:\n    image: postgres:16\n  redis:\n    image: redis:7\n  embed:\n    image: ghcr.io/acme/embed:1\n  rank:\n    image: ghcr.io/acme/rank:1\n',
};
const config = (body: string): string => `import { defineTestWorld } from '@starci/test-world';\nexport const { useTestWorld, useSandbox } = defineTestWorld({\n${body}\n});\n`;
const run = (t: TestContext, files: FileMap) => judged(t, TEST_WORLD_RULES, { files: { ...STACK, ...files } });
const messages = (t: TestContext, body: string): string[] => run(t, { [CONFIG]: config(body) }).map(item => `${item.line} ${item.message}`);

test('the world holds what its slot allows and root files with a role', (t) => {
  assert.deepEqual(said(run(t, {
    [`${WORLD}/global-setup.ts`]: 'export default () => {};\n', [`${WORLD}/pay.client.ts`]: 'export {};\n', [CONFIG]: config(''),
    [`${WORLD}/helpers.ts`]: 'export {};\n', [`${WORLD}/support/a.client.ts`]: 'export {};\n',
  })), [`BE_TEST_TOPOLOGY ${WORLD}/helpers.ts:1`, `BE_TEST_TOPOLOGY ${WORLD}/support/a.client.ts:1`]);
});

test('the declaration is a named or typed export of defineTestWorld', (t) => {
  const typed = "const world: TestWorldApi = defineTestWorld({});\nexport const useTestWorld = world.useTestWorld;\nexport const useSandbox = world.useSandbox;\n";
  assert.deepEqual(said(run(t, { [CONFIG]: typed })), []);
  assert.deepEqual(said(run(t, { [CONFIG]: 'export default defineTestWorld({});\n' })), [`BE_TEST_TOPOLOGY ${CONFIG}:1`]);
  assert.deepEqual(said(run(t, { [CONFIG]: 'const world = defineTestWorld({});\n' })), [`BE_TEST_TOPOLOGY ${CONFIG}:1`]);
});

test('a world that runs the change feed declares what the feed needs', (t) => {
  const [only, ...more] = messages(t, "  stacks: { debezium: {}, postgresql: {} },");
  assert.deepEqual(more, []);
  assert.match(only ?? '', /^3 .*logicalReplication must be true.*; stacks\.redis must be declared.*; \.starcistacks\/dev declares no `debezium` service/u);
});

test('nothing the stack runs is faked, but stateless compute that says why', (t) => {
  assert.deepEqual(messages(t, "  stacks: { embed: { fakedBy: 'gpu', reason: 'needs a GPU' } },\n  fakes: { gpu: gpuFake(), mailer: mailFake() },"), []);
  const found = messages(t, "  stacks: {\n    redis: { fakedBy: 'gpu', reason: 'x' },\n    nothing: { fakedBy: 'none', reason: '' },\n  },\n  fakes: { gpu: gpuFake(), rank: rankFake() },");
  assert.deepEqual(found.map(item => item.slice(0, 40)).length, 3);
  assert.match(found.join('\n'), /^4 .*redis is stateful \(a cache holds/mu);
  assert.match(found.join('\n'), /^5 .*declares no service nothing; there is no fakes entry and no fakes\/none\/ folder of that name; the reason is empty/mu);
  assert.match(found.join('\n'), /^7 the fakes entry rank fakes rank .*Only stateless compute/mu);
  assert.deepEqual(said(run(t, { [CONFIG]: config(''), [`${WORLD}/fakes/redis/server.ts`]: 'export {};\n' })), [`BE_TEST_TOPOLOGY ${WORLD}/fakes/redis/server.ts:1`]);
});
