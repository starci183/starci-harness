// proves: FE_TIER_DIRECTION
// proves: FE_SLOT_FILE_ROLE
// The server reader of a hooks domain (`fe-swr-outside-family`, hooks/<domain>/<name>.server.ts) in the slot manifest: it is the one file of a domain that may import an API
// operation, the one part of the hooks tier a route may import, and it is imported by its own path. A list of `mayImportSlots` names a slot, or one role of
// a slot (`fe.hooks#server`), on the importing side (`from`) and on the imported side (`to`); a name the manifest does not hold is refused.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { parseYaml } from '../runtime/engine/yaml.mjs';
import { allowsFile } from '../runtime/scripts/hfs/allows.mjs';
import { loadSlotManifest, openHfs } from '../runtime/scripts/hfs/slots.mjs';
import { APP } from './helpers/hfs-cli-fixture.mjs';

const RUNTIME = path.resolve(import.meta.dirname, '..', 'runtime');
const resolver = openHfs({ root: RUNTIME, declaration: structuredClone(APP) });
const at = (rel: string): string => `fe/apps/web/src/${rel}`;
const verdict = (from: string, to: string) => {
  const { allowed, reason } = resolver.importAllowed(at(from), at(to));
  return [allowed, reason];
};

const READER = 'hooks/orders/orderHead.server.ts';
const QUERY = 'modules/api/graphql/queries/query-order.ts';

test('a server reader imports an operation; every other file of the domain still does not', () => {
  assert.deepEqual(verdict(READER, QUERY), [true, 'allowed']);
  for (const file of ['hooks/orders/useOrder.ts', 'hooks/orders/index.ts', 'hooks/orders/orders.shared.ts']) assert.deepEqual(verdict(file, QUERY), [false, 'tierDirection'], file);
});

test('a route and a page owner import the reader by its own path; a route imports nothing else of the hooks', () => {
  assert.deepEqual(verdict('app/[locale]/orders/[slug]/opengraph-image.tsx', READER), [true, 'allowed']);
  assert.deepEqual(verdict('features/pages/OrderPage/index.tsx', READER), [true, 'allowed']);
  for (const file of ['hooks/orders/index.ts', 'hooks/orders/useOrder.ts', 'hooks/swr/index.ts']) assert.deepEqual(verdict('app/[locale]/page.tsx', file), [false, 'tierDirection'], file);
  assert.deepEqual(verdict('features/pages/OrderPage/index.tsx', 'hooks/orders/useOrder.ts'), [false, 'notPublicEntry']);
});

test('the domain folder names the reader; a nested one and one in a family folder have no place', () => {
  const allowed = (rel: string) => allowsFile(resolver, at(rel))?.allowed;
  assert.equal(allowed(READER), true);
  assert.equal(allowed('hooks/orders/deep/orderHead.server.ts'), false);
  assert.equal(allowed('hooks/swr/orderHead.server.ts'), false);
});

test('a tier restriction names slots and roles the manifest holds, and says from or to', () => {
  const load = (restriction: unknown) => {
    const doc = parseYaml(fs.readFileSync(path.join(RUNTIME, 'knowledge', 'hfs', 'slots.json'), 'utf8'));
    doc.tiers.fe.route.mayImportSlots = restriction;
    return () => loadSlotManifest({ text: JSON.stringify(doc) });
  };
  assert.doesNotThrow(load({ hooks: { to: ['fe.hooks#server', 'fe.hooks.swr'] } }));
  assert.throws(load({ hooks: { to: ['fe.hooks#nobody'] } }), /mayImportSlots\.hooks\.to names fe\.hooks#nobody/u);
  assert.throws(load({ hooks: { from: ['fe.hooks#server'] } }), /mayImportSlots\.hooks\.from names fe\.hooks#server, which is not a slot of the fe route tier/u);
  for (const shape of [{ hooks: {} }, { hooks: { via: ['fe.hooks'] } }, { hooks: { to: ['fe.hooks#a#b'] } }, { hooks: { to: [] } }]) assert.throws(load(shape), /mayImportSlots must map tier names/u);
});
