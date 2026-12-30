import test from 'node:test';
import assert from 'node:assert/strict';
import { archFixture, runArch, findings } from '../../../../test/helpers/hfs-arch-fixture.mjs';

// BE_PUBLIC_CONTRACT_FORM asks for a named contract. The checker drops the alias of a union it has already built, so a name derived from an
// `as const` list (`type Permission = (typeof PERMISSIONS)[number]`) was judged as the inline union it stands for.

const contracts = (functions: string[]) => [
  'export const PERMISSIONS = ["read", "write", "remove"] as const;',
  'export type Permission = (typeof PERMISSIONS)[number];',
  'export const ROLES = ["owner", "guest"] as const;',
  'export type Role = (typeof ROLES)[number];',
  ...functions,
  '',
].join('\n');

const hitsOf = (t: Parameters<typeof archFixture>[0], functions: string[]) => {
  const root = archFixture(t, {
    files: {
      'src/modules/domain/access/index.ts': "export * from './access.contracts';\n",
      'src/modules/domain/access/access.contracts.ts': contracts(functions),
    },
  });
  return findings(runArch(root), 'BE_PUBLIC_CONTRACT_FORM');
};

test('BE_PUBLIC_CONTRACT_FORM: a type named from an `as const` list is a named contract, as input, output, optional and inside a wrapper', t => {
  const hits = hitsOf(t, [
    'export const roleCan = (role: Role, permission: Permission): boolean => role === "owner" || permission === "read";',
    'export const firstOf = (role?: Role): Permission => (role === "owner" ? "write" : "read");',
    'export const permissionsOf = (roles: ReadonlyArray<Role>): ReadonlyArray<Permission> => (roles.length ? PERMISSIONS : []);',
    'export const laterOf = async (role: Role): Promise<Permission> => firstOf(role);',
  ]);
  assert.deepEqual(hits.map(item => item.message), []);
});

test('BE_PUBLIC_CONTRACT_FORM: a union, an object or a Record written in the signature is still refused', t => {
  const hits = hitsOf(t, [
    'export const byUnion = (role: "owner" | "guest"): boolean => role === "owner";',
    'export const byMixed = (role: Role | null): boolean => role === "owner";',
    'export const byObject = (input: { readonly role: Role }): boolean => input.role === "owner";',
    'export const toRecord = (role: Role): Record<string, Role> => ({ role });',
    'export const toUnion = (role: Role): "yes" | "no" => (role === "owner" ? "yes" : "no");',
  ]);
  const text = hits.map(item => item.message).join('\n');
  for (const name of ['byUnion', 'byMixed', 'byObject', 'toRecord', 'toUnion']) assert.match(text, new RegExp(`\\b${name} uses an inline`), text);
});
