// The template's Apollo clients over a network that fails or never answers: a read is asked again, a write is sent once, because
// nobody knows whether the server did it. A write the server refused for its session did nothing, so it goes again with a fresh token.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import ts from 'typescript';

const root = path.resolve(import.meta.dirname, '..');
const require = createRequire(import.meta.url);
const CLIENTS = path.join(root, 'templates/fe/transport/graphql/clients');
const FAST = { OPERATION_TIMEOUT_MS: 40, RETRY_POLICY: { initialDelayMs: 1, maxDelayMs: 2, maxAttempts: 3 } };

interface Outcome { data?: unknown; error?: { message: string } }
interface Client {
  query(options: Record<string, unknown>): Promise<Outcome>;
  mutate(options: Record<string, unknown>): Promise<Outcome>;
  subscribe(options: Record<string, unknown>): { subscribe(observer: Record<string, unknown>): unknown };
  stop(): void;
}
interface Session { tokens: string[]; refreshed: number }

const { gql } = require('@apollo/client') as { gql: (text: TemplateStringsArray) => unknown };
const READ = gql`query Orders { orders { id } }`;
const WRITE = gql`mutation PlaceOrder { placeOrder { id } }`;
const LISTEN = gql`subscription OrderPlaced { orderPlaced { id } }`;

/** Compiles one file of the template and, through its relative imports, the files it needs; the waits are short, the app's modules are the test's. */
const loader = (modules: Record<string, unknown>) => {
  const loaded = new Map<string, Record<string, unknown>>();
  const load = (file: string): Record<string, unknown> => {
    const known = loaded.get(file);
    if (known !== undefined) return known;
    const { outputText } = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
    const exports: Record<string, unknown> = {};
    loaded.set(file, exports);
    new Function('exports', 'require', outputText)(exports, (name: string) => {
      if (Object.hasOwn(modules, name)) return modules[name];
      if (!name.startsWith('.')) return require(name);
      const target = path.resolve(path.dirname(file), name);
      return load(fs.existsSync(`${target}.ts`) ? `${target}.ts` : path.join(target, 'index.ts'));
    });
    if (path.basename(file) === 'options.ts') Object.assign(exports, FAST);
    return exports;
  };
  return load;
};

/** One of the two clients over `answer`, and every request that reached the network. */
const clientOver = (t: TestContext, name: 'auth' | 'no-auth', answer: (attempt: number, init: RequestInit) => Promise<Response>) => {
  const session: Session = { tokens: ['old', 'new'], refreshed: 0 };
  const sent: string[] = [];
  const load = loader({
    '@/modules/config': { graphqlUrl: () => 'http://api.test/graphql' },
    '@/modules/auth': {
      authClient: {
        accessToken: () => Promise.resolve(session.tokens[session.refreshed]),
        refreshAccessToken: () => { session.refreshed += 1; return Promise.resolve(session.tokens[session.refreshed]); },
      },
    },
  });
  const real = globalThis.fetch;
  globalThis.fetch = (_input, init = {}) => {
    sent.push(new Headers(init.headers).get('authorization') ?? '');
    return answer(sent.length, init);
  };
  const made = load(path.join(CLIENTS, 'clients', `${name}.ts`));
  const create = made[name === 'auth' ? 'createAuthApolloClient' : 'createNoAuthApolloClient'] as (options: { signal: undefined }) => Client;
  const client = create({ signal: undefined });
  t.after(() => { globalThis.fetch = real; client.stop(); });
  return { client, sent, session };
};

const json = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }));
const lost = () => Promise.reject(new TypeError('Failed to fetch'));
const silent = (_attempt: number, init: RequestInit) => new Promise<Response>((_resolve, reject) => { init.signal?.addEventListener('abort', () => { reject(new Error('aborted')); }); });
const broken = () => json({ message: 'bad gateway' }, 502);
const settled = async (work: Promise<Outcome>) => {
  try {
    return (await work).error;
  } catch (error) {
    return error;
  }
};

for (const name of ['auth', 'no-auth'] as const) {
  for (const [what, answer] of [['is lost on the way', lost], ['gets no answer in time', silent], ['meets a broken gateway', broken]] as const) {
    test(`${name}: a mutation that ${what} is sent once and its failure is told`, async (t) => {
      const { client, sent } = clientOver(t, name, answer);
      assert.ok(await settled(client.mutate({ mutation: WRITE })));
      assert.equal(sent.length, 1);
    });
    test(`${name}: a query that ${what} is asked again, three times in all`, async (t) => {
      const { client, sent } = clientOver(t, name, answer);
      assert.ok(await settled(client.query({ query: READ })));
      assert.equal(sent.length, 3);
    });
  }
}

test('a query whose second try is answered gives that answer', async (t) => {
  const { client, sent } = clientOver(t, 'auth', (attempt) => (attempt === 1 ? lost() : json({ data: { orders: [] } })));
  assert.deepEqual((await client.query({ query: READ })).data, { orders: [] });
  assert.equal(sent.length, 2);
});

test('what is neither a query nor a mutation is not sent again', async (t) => {
  const { client, sent } = clientOver(t, 'auth', lost);
  await new Promise<void>((resolve) => { client.subscribe({ query: LISTEN }).subscribe({ next: () => { resolve(); }, error: () => { resolve(); }, complete: resolve }); });
  await new Promise((resolve) => { setTimeout(resolve, 30); });
  assert.equal(sent.length, 1);
});

test('a mutation refused for an old session goes again once, with the fresh token', async (t) => {
  const refused = { errors: [{ message: 'sign in', extensions: { code: 'UNAUTHENTICATED' } }] };
  const { client, sent, session } = clientOver(t, 'auth', (attempt) => json(attempt === 1 ? refused : { data: { placeOrder: { id: 'o1' } } }));
  assert.deepEqual((await client.mutate({ mutation: WRITE })).data, { placeOrder: { id: 'o1' } });
  assert.deepEqual(sent, ['Bearer old', 'Bearer new']);
  assert.equal(session.refreshed, 1);
});

test('a mutation lost after its session was renewed is not sent a third time', async (t) => {
  const refused = { errors: [{ message: 'sign in', extensions: { code: 'UNAUTHENTICATED' } }] };
  const { client, sent } = clientOver(t, 'auth', (attempt) => (attempt === 1 ? json(refused) : lost()));
  assert.ok(await settled(client.mutate({ mutation: WRITE })));
  assert.equal(sent.length, 2);
});
