import assert from 'node:assert/strict';
import { test } from 'node:test';
import { judged, said } from '../../../../../test/helpers/tree-fixture.mjs';
import { PUBLIC_CONTRACT_RULES } from './be-contracts-public.mjs';

const DIR = 'src/modules/domain/access';
const contracts = `export const PERMISSIONS = ['read', 'write'] as const;
export type Permission = (typeof PERMISSIONS)[number];
export type Role = 'owner' | 'guest';
export interface View { readonly id: string }
`;
const head = "import { PERMISSIONS, type Permission, type Role, type View } from './access.contracts';\n";
const app = (functions: readonly string[]) => ({ files: {
  [`${DIR}/index.ts`]: "export * from './access.policy';\n",
  [`${DIR}/access.contracts.ts`]: contracts,
  [`${DIR}/access.policy.ts`]: `${head}${functions.join('\n')}\n`,
} });

test('a named type is a contract, inside wrappers, as an alias of a union, and through `typeof` of a scalar', (t) => {
  assert.deepEqual(said(judged(t, PUBLIC_CONTRACT_RULES, app([
    'export const can = (role: Role, permission: Permission): boolean => true;',
    'export const first = (role?: Role, ids?: readonly string[]): Promise<ReadonlyArray<View>> => [];',
    'export const flag = (on: true | false, name: \'a\' | string, when: Date): Map<string, View> => new Map();',
    'export const made = factory();',
    'export const held = (role: Role | null, id?: string | undefined): Promise<View | null> => null;',
    'const hidden = (input: { a: 1 }): void => {};',
  ]))), []);
});

test('a shape written in place of a name is refused, as input and as output', (t) => {
  const findings = judged(t, PUBLIC_CONTRACT_RULES, app([
    "export const byUnion = (role: 'owner' | 'guest'): boolean => true;",
    'export const byMixed = (role: Role | View): boolean => true;',
    'export const byObject = (input: { readonly role: Role }): boolean => true;',
    'export const toRecord = (role: Role): Record<string, Role> => ({ role });',
    'export const toLater = async (role: Role): Promise<[Role]> => [role];',
    'export const byConstant = (list: typeof PERMISSIONS): void => {};',
  ]));
  assert.deepEqual(findings.map(item => `${item.line} ${item.message.split(';')[0]}`).sort(), [
    '2 byUnion uses an inline object/union input', '3 byMixed uses an inline object/union input', '4 byObject uses an inline object/union input',
    '5 toRecord uses an inline object/union output', '6 toLater uses an inline object/union output', '7 byConstant uses an inline object/union input',
  ]);
});

test('a type left out is refused, on a function, a method, an interface and a use case', (t) => {
  const findings = judged(t, PUBLIC_CONTRACT_RULES, { files: {
    [`${DIR}/index.ts`]: "export { run, Reader, type Port, facade } from './access.policy';\n",
    [`${DIR}/access.policy.ts`]: `export function run(id) {}
export class Base { load(id: string): { a: 1 } { return { a: 1 }; } }
export class Reader extends Base { private own(a) {} static at(a: string) {} readonly on: (a: { b: 1 }) => void = () => {}; }
export interface Port { send(a: string & { b: 1 }): void; late?: (a) => void }
export const facade = { open(a) {}, other: (a) => a };
`,
    [`${DIR}/pay.use-case.ts`]: 'export class PayUseCase { execute(input: { id: string }): void {} helper(a) {} }\n',
    [`${DIR}/wired.module.ts`]: 'export function wire(a) {}\n',
  } });
  assert.deepEqual(findings.map(item => `${(item.path ?? '').split('/').at(-1)}:${item.line} ${item.message.split(/[;.]( |$)/u)[0]?.replace(/ (must|uses) .*/u, '')} ${item.message.includes('inline') ? 'inline' : 'missing'}`).sort(), [
    'access.policy.ts:1 run missing', 'access.policy.ts:1 run missing',
    'access.policy.ts:3 Reader.at missing', 'access.policy.ts:3 Reader.load inline', 'access.policy.ts:3 Reader.on inline',
    'access.policy.ts:4 Port.send inline',
    'access.policy.ts:5 facade.open missing', 'access.policy.ts:5 facade.open missing',
    'pay.use-case.ts:1 execute inline',
  ].sort());
});

test('a class with the decorator of a Nest module is wiring, not surface', (t) => {
  const files = (decorator: string) => ({ files: {
    [`${DIR}/index.ts`]: "export { AccessModule } from './access.module-setup';\n",
    [`${DIR}/access.module-setup.ts`]: `import { Module } from '@nestjs/common';\n${decorator}export class AccessModule { static register(options) {} }\n`,
  } });
  assert.deepEqual(said(judged(t, PUBLIC_CONTRACT_RULES, files('@Module({})\n'))), []);
  assert.equal(judged(t, PUBLIC_CONTRACT_RULES, files('')).length, 2);
});
