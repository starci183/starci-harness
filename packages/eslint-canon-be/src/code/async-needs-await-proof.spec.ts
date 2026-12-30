// proves: BE_ASYNC_NO_AWAIT
import test from 'node:test';
import { asyncNeedsAwait } from './async-discipline.ts';
import { appDeclaration } from '../../fixtures/app.ts';
import { BE_DECLARATION, TYPED_ROOT, at, ruleTester } from '../../fixtures/typed/tester.ts';
import { hfsFromDeclaration } from '../lib/hfs.ts';

test(`Async await valid and invalid cases`, () => {
  const hfs = hfsFromDeclaration({ ...appDeclaration('be', BE_DECLARATION) }, TYPED_ROOT);
  const filename = at('src/modules/domain/plan/plan.service.ts');
  ruleTester({ root: TYPED_ROOT, hfs }).run('async-needs-await', asyncNeedsAwait, {
    valid: [
      { filename, code: 'async function load(): Promise<number> { return await Promise.resolve(1); }' },
      { filename, code: 'function load(): number { return 1; }' },
      { filename, code: 'async function load(): Promise<number> { return 1; }' },
      { filename, code: 'async function load() { await using cleanup = acquire(); return Promise.resolve(1) }' },
      { filename, code: 'class Port extends Base { async load(): Promise<number> { return 1; } }' },
      { filename, code: 'async function load(): Promise<number> { return Promise.resolve(1); }' },
      { filename, code: 'const load = async (p: Promise<number>) => p;' },
      { filename, code: 'async function load() { const nested = async () => await Promise.resolve(1); return nested(); }' },
    ],
    invalid: [
      { filename, code: 'async function load() {}', errors: [{ messageId: 'noAwait' }] },
      { filename, code: 'const load = async () => {}', errors: [{ messageId: 'noAwait' }] },
    ],
  });
});
