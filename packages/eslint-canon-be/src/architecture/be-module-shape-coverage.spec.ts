// proves: BE_MODULE_SHAPE
// proves: BE_MODULE_SHAPE
import test from 'node:test';
import { appDeclaration } from '../../fixtures/app.ts';
import { at, BE_DECLARATION, TYPED_ROOT, typedTester } from '../../fixtures/typed/tester.ts';
import { hfsFromDeclaration } from '../lib/hfs.ts';
import { noModuleLet, noNewInjectable } from './module-shape.ts';

const MODULE = at('src/modules/domain/plan/plan.module.ts');

test(`accepts valid modules and rejects module-shape violations`, () => {
  const hfs = hfsFromDeclaration({ ...appDeclaration('be', BE_DECLARATION) }, TYPED_ROOT);
  const settings = { starci: { hfs } };
  const tester = typedTester();

  tester.run('no-new-injectable', noNewInjectable, {
    valid: [{ filename: MODULE, settings, code: 'const p = new Map()' }],
    invalid: [{
      filename: MODULE,
      settings,
      code: '@Injectable() class LocalThing {} const t = new LocalThing()',
      errors: [{ messageId: 'construct' }],
    }],
  });

  tester.run('no-module-let', noModuleLet, {
    valid: [{ filename: MODULE, settings, code: 'const x = 1; function f() { let y = 2; return y }' }],
    invalid: [{ filename: MODULE, settings, code: 'let counter = 0', errors: [{ messageId: 'mutable' }] }],
  });
});
