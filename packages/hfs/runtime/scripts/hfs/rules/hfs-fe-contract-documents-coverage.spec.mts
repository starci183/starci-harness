// proves: FE_GRAPHQL_CONTRACT
// proves: FE_GRAPHQL_CONTRACT
import test from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { feContractFindings } from './fe-contract-documents.mjs';

const CONTRACT = 'be/contracts/shop/schema.graphql';
const DOCUMENT = 'fe/apps/web/src/modules/api/graphql/product.graphql';
const SCHEMA = 'type Query { product(id: ID!): Product! }\ntype Product { id: ID!, name: String! }\n';

function check(t: TestContext, document: string) {
  const repoRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-document-coverage-'));
  t.after(() => fs.rmSync(repoRoot, { recursive: true, force: true }));
  const entries = { [CONTRACT]: SCHEMA, [DOCUMENT]: document };
  for (const [file, text] of Object.entries(entries)) {
    const target = path.join(repoRoot, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, text);
  }
  // reason: the rule's declared context has no `repo`, yet the spec feeds it the edition it is proven in; a variable (not a literal) carries it.
  const context = { repoRoot, files: Object.keys(entries), repo: {} };
  return feContractFindings(context);
}

test(`FE_GRAPHQL_CONTRACT: a document selecting an undeclared field is refused`, (t) => {
  const findings = check(t, 'query Product($id: ID!) { product(id: $id) { id price } }');
  assert.deepEqual(findings.map(({ code, path: file, operation, service }) => [code, file, operation, service]), [
    ['FE_GRAPHQL_CONTRACT', DOCUMENT, 'Product', 'shop'],
  ]);
  assert.match(findings[0]!.message, /price is not a field of Product/);
});

test(`FE_GRAPHQL_CONTRACT: a document omitting a required argument is refused`, (t) => {
  const findings = check(t, 'query Product { product { id name } }');
  assert.deepEqual(findings.map(({ code }) => code), ['FE_GRAPHQL_CONTRACT']);
  assert.match(findings[0]!.message, /omits id/);
});

test(`FE_GRAPHQL_CONTRACT: a document matching its serving contract passes`, (t) => {
  assert.deepEqual(check(t, 'query Product($id: ID!) { product(id: $id) { id name } }'), []);
});

test(`FE_GRAPHQL_CONTRACT: a fragment a gql template imports from a sibling file, directly or re-exported, is read there`, (t) => {
  const repoRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-document-fragment-'));
  t.after(() => fs.rmSync(repoRoot, { recursive: true, force: true }));
  const folder = 'fe/apps/web/src/modules/api/graphql';
  const entries: Record<string, string> = {
    [CONTRACT]: SCHEMA,
    [`${folder}/fields.ts`]: 'import { gql } from "graphql-tag"\nconst ID = gql`fragment Id on Product { id }`\nexport { ID as ID_FIELDS }\n',
    [`${folder}/board.ts`]: 'import { gql } from "graphql-tag"\nimport { ID_FIELDS } from "./fields"\nexport const FIELDS = gql`fragment Fields on Product { ...Id name } ${ID_FIELDS}`\n',
    [`${folder}/again.ts`]: 'export { FIELDS as PRODUCT_FIELDS } from "./board"\n',
    [`${folder}/product.ts`]: 'import { gql } from "graphql-tag"\nimport { PRODUCT_FIELDS } from "./again"\nexport const q = gql`query Product($id: ID!) { product(id: $id) { ...Fields } } ${PRODUCT_FIELDS}`\n',
  };
  for (const [file, text] of Object.entries(entries)) {
    fs.mkdirSync(path.dirname(path.join(repoRoot, file)), { recursive: true });
    fs.writeFileSync(path.join(repoRoot, file), text);
  }
  const findings = () => feContractFindings({ repoRoot, files: Object.keys(entries) }).map(({ message }) => message);
  assert.deepEqual(findings(), []);
  fs.writeFileSync(path.join(repoRoot, `${folder}/again.ts`), 'export const other = 1\n');
  assert.match(findings().join('\n'), /cannot be resolved/);
});
