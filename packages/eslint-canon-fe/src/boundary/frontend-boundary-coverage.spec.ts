// proves: FE_SERVER_ACTION_FORBIDDEN
// proves: FE_STACK_FORBIDDEN
import test from 'node:test';
import { RuleTester } from 'eslint';
import tsParser from '@typescript-eslint/parser';
import { appDeclaration } from '../../../eslint-canon-be/fixtures/app.ts';
import { at, canonTester, TYPED_ROOT } from '../../fixtures/typed/tester.ts';
import { hfsFromDeclaration } from '../lib/hfs.ts';
import { noServerAction } from './client-boundary.ts';

test(`no-server-action accepts valid modules and rejects directives`, () => {
  const declaration = { ...appDeclaration('fe', { apps: [{ name: 'web', kind: 'next' }] }) };
  const hfs = hfsFromDeclaration(declaration, TYPED_ROOT);
  const tester = canonTester(new RuleTester({ languageOptions: { parser: tsParser }, settings: { starci: { hfs } } }));
  tester.run('no-server-action', noServerAction, {
    valid: [
      { filename: at('apps/web/src/modules/orders/format.ts'), code: "export const label = 'use server';" },
      { filename: at('apps/web/src/modules/orders/save.ts'), code: "export const save = () => { const text = 'use server'; return text; };" },
    ],
    invalid: [
      { filename: at('apps/web/src/modules/orders/actions.ts'), code: "'use strict'; 'use server'; export const save = async () => 1;", errors: [{ messageId: 'action' }] },
      { filename: at('apps/web/src/modules/orders/save.ts'), code: "export async function save() { 'use server'; return 1; }", errors: [{ messageId: 'action' }] },
      { filename: at('apps/web/src/modules/orders/inline.ts'), code: "export const save = async () => { 'use server'; return 1; };", errors: [{ messageId: 'action' }] },
    ],
  });
});
