import test from 'node:test';
import assert from 'node:assert/strict';
import { archFixture, runArch, findings } from '../../../../test/helpers/hfs-arch-fixture.mjs';

// HFS_DUPLICATE_CODE (`duplicate-code`): a constructor whose every parameter is a parameter property without an initialiser declares what is
// injected, it is no logic, so two services that inject the same things are no copy. A plain parameter, an initialiser and every
// constructor body stay compared.

// Eight injected things, one a line, dense enough that eight lines pass the token threshold, and of mixed shapes: a block of one
// repeating line shape is ignored by itself.
const INJECTED: ReadonlyArray<[decorators: string, modifiers: string, name: string, type: string]> = [
  ['@InjectRepository(Order)', 'private readonly', 'orders', 'Repository<Order>'],
  ['@Inject(PAYMENTS)', 'private readonly', 'payments', 'PaymentService'],
  ['@InjectLogger()', 'private readonly', 'logger', 'Logger'],
  ['@Inject(CATALOG)', 'protected readonly', 'catalog', 'Port<Item, string>'],
  ['@Inject(MAIL) @Optional()', 'readonly', 'mailer?', 'Mailer'],
  ['@Inject(CLOCK)', 'public', 'clock', 'Clock | null'],
  ['@Inject(STOCK) @Optional()', 'private', 'stock', 'Stock[]'],
  ['@Inject(AUDIT)', 'private', 'audit', '{ write(line: string): void }'],
];

const injected = (plain: (name: string) => boolean = () => false, initialiser = '') => INJECTED.map(([decorators, modifiers, name, type], index) =>
  `    ${decorators} ${plain(name) ? '' : `${modifiers} `}${name}: ${type}${index === 1 ? initialiser : ''},`);

const body = [
  '    const first = input + 1;',
  '    const second = first * 2;',
  '    const third = second - 3;',
  '    const fourth = third + first;',
  '    const fifth = fourth * second;',
  '    const sixth = fifth - third;',
  '    const seventh = sixth + fourth;',
  '    const eighth = seventh * first;',
  '    const ninth = eighth - second;',
  '    const tenth = ninth + third + input;',
  '    const eleventh = tenth * fourth;',
  '    const twelfth = eleventh - fifth;',
  '    this.total = twelfth + eighth + second + third;',
];

const service = (name: string, parameters: string[], constructorBody: string[] = [], method: string[] = []) => [
  `export class ${name} {`,
  '  total = 0;',
  '  constructor(',
  ...parameters,
  '  ) {',
  ...constructorBody,
  '  }',
  ...(method.length ? ['  run(input: number): void {', ...method, '  }'] : []),
  '}',
  '',
].join('\n');

/** The duplicate findings of two services of two owners built from the same parts. */
const clones = (t: Parameters<typeof archFixture>[0], parameters: string[], constructorBody: string[] = [], method: string[] = []) => {
  const root = archFixture(t, {
    files: {
      'src/modules/domain/a/index.ts': service('AlphaService', parameters, constructorBody, method),
      'src/modules/domain/b/index.ts': service('BetaService', parameters, constructorBody, method),
    },
  });
  return findings(runArch(root), 'HFS_DUPLICATE_CODE');
};

test('HFS_DUPLICATE_CODE: two services with the same eight injected things are no copy', t => {
  assert.deepEqual(clones(t, injected()), []);
});

test('HFS_DUPLICATE_CODE: the same two with an equal long method body still are, and the block is the body', t => {
  const hits = clones(t, injected(), [], body);
  assert.equal(hits.length, 1, JSON.stringify(hits));
  assert.ok((hits[0]?.line ?? 0) > 3 + injected().length, `the block starts after the parameter list: ${String(hits[0]?.message)}`);
});

test('HFS_DUPLICATE_CODE: an equal constructor body stays compared', t => {
  assert.equal(clones(t, injected(), body).length, 1);
});

test('HFS_DUPLICATE_CODE: a constructor with a plain parameter stays compared', t => {
  assert.equal(clones(t, injected(name => name === 'audit')).length, 1);
  assert.equal(clones(t, injected(() => true)).length, 1);
});

test('HFS_DUPLICATE_CODE: a constructor with an initialised parameter stays compared', t => {
  assert.equal(clones(t, injected(undefined, ' = fallback')).length, 1);
});
