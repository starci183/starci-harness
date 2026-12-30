// proves: BE_TRANSPORT_SHAPE
// proves: BE_TRANSPORT_SHAPE
import test from 'node:test';
import { appDeclaration } from '../../fixtures/app.ts';
import { at, BE_DECLARATION, ruleTester, TYPED_ROOT } from '../../fixtures/typed/tester.ts';
import { hfsFromDeclaration } from '../lib/hfs.ts';
import { noGraphqlJson, noResponseEnvelope, transportIsThin } from './transport.ts';
const resolver = at('src/features/api/plan/transport/graphql/place-order.resolver.ts');
const busImport = 'import { CommandBus } from "@nestjs/cqrs"; import { Mutation, Resolver } from "@nestjs/graphql";';
const thinDoor = '@Resolver() export class R { constructor(private readonly bus: CommandBus) {} @Mutation(() => String) place() { return this.bus.execute(new Place()); } }';

test(`\`be-transport-shape\` accepts valid doors and rejects capability transport declarations`, () => {
  const hfs = hfsFromDeclaration({ ...appDeclaration('be', BE_DECLARATION) }, TYPED_ROOT);
  const tester = ruleTester({ root: TYPED_ROOT, hfs });
  tester.run('transport-is-thin', transportIsThin, {
    valid: [{ filename: resolver, code: busImport + thinDoor }],
    invalid: [{ filename: resolver, code: busImport + '@Resolver() export class R { constructor(private readonly bus: CommandBus) {} @Mutation(() => String) place() { return 1; } }', errors: [{ messageId: 'none' }] }],
  });
  tester.run('no-response-envelope', noResponseEnvelope, {
    valid: [{ filename: resolver, code: 'export class R { place() { return { id: 1 }; } }' }],
    invalid: [{ filename: resolver, code: 'export class R { place() { return { success: true, data: 1 }; } }', errors: [{ messageId: 'literal' }] }],
  });
  tester.run('no-graphql-json', noGraphqlJson, {
    valid: [{ filename: resolver, code: 'import { GraphQLDateTime } from "graphql-scalars"; export const scalar = GraphQLDateTime;' }],
    invalid: [],
  });
});
