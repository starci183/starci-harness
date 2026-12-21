import test from 'node:test';
import assert from 'node:assert/strict';
import ts from 'typescript';
import { createGraphReader } from '../emit/static-graph.mjs';

function compose(specifier: string, call: string, name = 'lazyProvider') {
  const text = `
    import { Module } from '@nestjs/common';
    import { GraphQLModule, Resolver } from '@nestjs/graphql';
    import { ${name} as bind } from '${specifier}';
    @Resolver() class ActualResolver {}
    @Resolver() class TargetResolver {}
    const handles = [${call}];
    @Module({ imports: [GraphQLModule.forRoot({ autoSchemaFile: true })], providers: [...handles, ActualResolver] })
    export class AppModule {}
  `;
  const file = '/app.module.ts';
  const host = { read: (path: string) => path === file ? text : null, resolve: () => null };
  return createGraphReader({ ts, host }).compose(file);
}

test('the lazy handle registers no resolver of its own and preserves adjacent providers', () => {
  assert.deepEqual(compose('@starci/nest-kit', 'bind(TargetResolver)')?.resolvers, [{ file: '/app.module.ts', name: 'ActualResolver' }]);
});

test('a different import, unknown factory or invalid arity still prevents contract emission', () => {
  const undecided = /a provider list cannot be decided/u;
  assert.throws(() => compose('other-package', 'bind(TargetResolver)'), undecided);
  assert.throws(() => compose('@starci/nest-kit', 'bind(TargetResolver)', 'otherFactory'), undecided);
  assert.throws(() => compose('@starci/nest-kit', 'bind()'), undecided);
});
