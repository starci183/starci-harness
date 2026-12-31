import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { FileMap } from '../../../../../../../test/helpers/side-fixture.mjs';
import { judged, said } from '../../../../../../../test/helpers/tree-fixture.mjs';
import { COMPOSE_OWNER_RULES } from './be-compose-owners.mjs';

const DOMAIN = 'src/modules/domain/order';
const MAILER = 'src/modules/integrations/mailer';
const PASSPORT = 'src/modules/integrations/passport';
const manifest = JSON.stringify({ name: 'fixture', private: true, dependencies: { stripe: '1.0.0', rxjs: '1.0.0', jose: '1.0.0', '@starci/auth': '1.0.0' } });
const uses = (specifier: string) => `import x from '${specifier}';\nexport { x };\n`;
const passport = "import { verifier } from '@starci/auth/server';\nexport { verifier };\n";
const run = (t: Parameters<typeof judged>[0], files: FileMap) => said(judged(t, COMPOSE_OWNER_RULES, {
  files: { '../package.json': manifest, ...files }
}));

test('an SDK inside its one integration, a pure library and the composed verifier are silent', (t) => {
  assert.deepEqual(run(t, {
    [`${MAILER}/mailer.client.ts`]: uses('stripe'),
    [`${DOMAIN}/a.ts`]: uses('rxjs'),
    [`${PASSPORT}/index.ts`]: passport,
  }), []);
});

test('an SDK outside an integration and in a second one', (t) => {
  assert.deepEqual(run(t, {
    [`${MAILER}/mailer.client.ts`]: uses('stripe'),
    'src/modules/integrations/other/other.client.ts': uses('stripe'),
    [`${DOMAIN}/a.ts`]: uses('stripe'),
    [`${PASSPORT}/index.ts`]: passport,
  }), [`BE_THIRD_PARTY_OWNER ${DOMAIN}/a.ts:1`, `BE_THIRD_PARTY_OWNER ${MAILER}/mailer.client.ts:1`, 'BE_THIRD_PARTY_OWNER src/modules/integrations/other/other.client.ts:1'].sort());
});

test('a second verifier, a decoder and a passport that composes none', (t) => {
  assert.deepEqual(run(t, {
    [`${DOMAIN}/token.ts`]: "import { jwtVerify, decodeJwt, type JWTPayload } from 'jose';\nexport { jwtVerify, decodeJwt };\nexport type { JWTPayload };\n",
    [`${PASSPORT}/index.ts`]: 'export const passport = 1;\n',
  }).filter(line => line.startsWith('BE_AUTH')), [`BE_AUTH_JWT_OWN_JWKS ${DOMAIN}/token.ts:1`, `BE_AUTH_JWT_OWN_JWKS ${DOMAIN}/token.ts:1`, `BE_AUTH_JWT_OWN_JWKS ${PASSPORT}/index.ts:1`]);
});
