// fe-transport.spec.mts - each transport library in its home, one client, and operations that run through it.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import type { FileMap } from '../../../../../../test/helpers/side-fixture.mjs';
import { judged, said } from '../../../../../../test/helpers/tree-fixture.mjs';
import { FE_TRANSPORT_RULES as RULES } from './fe-transport.mjs';

/** The findings of one code over an app with these files, paths from the fe side. */
const of = (t: TestContext, code: string, files: FileMap, apps?: { name: string; kind: string }[]): string[] => said(judged(t, RULES, { profile: 'fe', files, ...(apps ? { apps } : {}) }).filter(item => item.ruleId === code));
const S = 'apps/web/src';
const API = `${S}/modules/api`;
const CLIENT = `${API}/graphql/clients/client.ts`;
const QUERY = `${API}/graphql/queries/query-cart.ts`;
const READER = `${API}/sse/clients/reader.ts`;
const STREAM = `${API}/sse/cart/stream-cart.ts`;
const UTIL = `${S}/modules/utils/a.ts`;
const app = {
  [CLIENT]: "import { ApolloClient } from '@apollo/client';\nexport const client = new ApolloClient({});\n", [READER]: 'export const read = 1;\n',
  [QUERY]: "import { client } from '../clients/client';\nexport const query = client;\n", [STREAM]: "import { read } from '../clients/reader';\nexport const stream = read;\n",
};

test('an app with one client, operations on it and libraries in their homes', (t) => {
  assert.deepEqual(of(t, 'FE_TRANSPORT_OWNER', { ...app, [`${API}/rest/upload.ts`]: "import axios from 'axios';\n", [UTIL]: "import type { ApolloError } from '@apollo/client';\n" }), []);
});

test('a client library outside its home is told once', (t) => {
  assert.deepEqual(of(t, 'FE_TRANSPORT_OWNER', { ...app, [UTIL]: "import axios from 'axios';\n" }), [`FE_TRANSPORT_OWNER ${UTIL}:1`]);
});

test('a library outside its home, a second transport and a second client are findings', (t) => {
  assert.deepEqual(of(t, 'FE_TRANSPORT_OWNER', {
    ...app,
    [UTIL]: "import { gql } from '@apollo/client';\nimport ky from 'ky';\nimport { ApolloClient } from '@apollo/client';\nexport const other = new ApolloClient({});\n",
    [QUERY]: 'export const query = 1;\n',
    [STREAM]: 'export const stream = 1;\n',
    [`${API}/rest/upload.ts`]: "import { read } from '../sse/clients/reader';\n",
  }), [
    `FE_TRANSPORT_OWNER ${QUERY}:1`, `FE_TRANSPORT_OWNER ${API}/rest/upload.ts:1`, `FE_TRANSPORT_OWNER ${STREAM}:1`,
    // `ky` (line 2) is the manifest's FE_STACK_FORBIDDEN, and the construction is told at its import.
    ...[1, 3].map(line => `FE_TRANSPORT_OWNER ${UTIL}:${line}`),
  ].sort());
  assert.deepEqual(of(t, 'FE_TRANSPORT_OWNER', { ...app, [`${S}/modules/api/graphql/clients/client.ts`]: app[CLIENT], 'apps/admin/src/modules/api/graphql/clients/client.ts': app[CLIENT] }, [{ name: 'web', kind: 'next' }, { name: 'admin', kind: 'next' }]).filter(line => line.includes('clients/client.ts')), [
    `FE_TRANSPORT_OWNER apps/admin/src/modules/api/graphql/clients/client.ts:1`, `FE_TRANSPORT_OWNER ${CLIENT}:1`,
  ]);
});
