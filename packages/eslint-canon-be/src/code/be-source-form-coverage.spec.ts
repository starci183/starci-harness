// proves: BE_SOURCE_FORM
// proves: BE_SOURCE_FORM
// proves: BE_PUBLIC_CONTRACT_FORM
// proves: BE_PUBLIC_CONTRACT_FORM
// The lint enforcers of `be-source-form`; its repository enforcer (`source-suffix` of `starci app check`) is proved in packages/hfs/runtime/scripts/hfs/be-source-form-source-suffix.spec.mts.
import test from 'node:test';
import tsParser from '@typescript-eslint/parser';
import { appDeclaration } from '../../fixtures/app.ts';
import { at, BE_DECLARATION, TYPED_ROOT } from '../../fixtures/typed/tester.ts';
import { hfsFromDeclaration } from '../lib/hfs.ts';
import { noNonAsciiSource, noRestatedNameJsdoc, requireEnumMemberJsdoc, requireExportJsdoc } from './comments.ts';
import { noDefaultExport, noVersionInName } from './naming.ts';
import { noInlineObjectType, noInlineParamType } from './type-safety.ts';
import { canonRuleTester } from "../../fixtures/rule-tester.ts";

const domain = at('src/modules/domain/order/order.service.ts');

test(`\`be-source-form\` accepts documented named source and rejects forbidden forms`, () => {
  const hfs = hfsFromDeclaration({ ...appDeclaration('be', BE_DECLARATION) }, TYPED_ROOT);
  const tester = canonRuleTester({
    languageOptions: { parser: tsParser, ecmaVersion: 2022, sourceType: 'module' },
    settings: { starci: { hfs } },
  });
  tester.run('require-export-jsdoc', requireExportJsdoc, {
    valid: ['/** Reads the rows visible to this caller. */\nexport const readRows = () => [];'],
    invalid: [{ code: 'export const readRows = () => [];', errors: [{ messageId: 'jsdoc' }] }],
  });
  tester.run('require-enum-member-jsdoc', requireEnumMemberJsdoc, {
    valid: ['export enum Verdict { /** No grant is made before settlement. */ Pending }'],
    invalid: [{ code: 'export enum Verdict { Pending }', errors: [{ messageId: 'jsdoc' }] }],
  });
  tester.run('no-non-ascii-source', noNonAsciiSource, {
    valid: [{ filename: domain, code: '// The transfer is complete.\nexport const complete = true;' }],
    invalid: [{ filename: domain, code: '// done \u2705\nexport const complete = true;', errors: [{ messageId: 'nonAscii' }] }],
  });
  tester.run('no-restated-name-jsdoc', noRestatedNameJsdoc, {
    valid: ['/** Reads an authorized member. */\nexport const readUser = () => null;'],
    invalid: [{ code: '/** The read user function. */\nexport const readUser = () => null;', errors: [{ messageId: 'restated' }] }],
  });
  tester.run('no-version-in-name', noVersionInName, {
    valid: ['export class SchemaReader {}'],
    invalid: [{ code: 'export class SchemaV3Reader {}', errors: [{ messageId: 'versioned' }] }],
  });
  tester.run('no-inline-object-type', noInlineObjectType, {
    valid: ['interface Input { id: string } export const readInput = (input: Input) => input;'],
    invalid: [{ code: 'export const readInput = (input: { id: string }) => input;', errors: [{ messageId: 'inlineObjectType' }] }],
  });
  tester.run('no-inline-param-type', noInlineParamType, {
    valid: ['interface Input { id: string } export const readInput = ({ id }: Input) => id;'],
    invalid: [{ code: 'export const readInput = ({ id }: { id: string }) => id;', errors: [{ messageId: 'inline' }] }],
  });
  tester.run('no-default-export', noDefaultExport, {
    valid: [{ filename: domain, code: 'export class OrderService {}' }],
    invalid: [{ filename: domain, code: 'export default class OrderService {}', errors: [{ messageId: 'default' }] }],
  });
});
