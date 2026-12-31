// side-tree.spec.mts - what a skeleton keeps, where imports lead and what a name ends at, on one small app.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { archFixture, ts, type FileMap } from '../../../../test/helpers/hfs-arch-fixture.mjs';
import { loadArchitectureConfig } from '../architecture/config.mjs';
import { skeletonReader } from './read-skeleton.mjs';
import { treeReader } from './side-tree.mjs';
import { placeOf, type Skeleton } from './skeleton.mjs';

const OUT = 'export const T = 1, I = 1, q = 1, u = 1, V = 1;\n';
const tsconfig = JSON.stringify({ compilerOptions: { target: 'ES2022', module: 'ESNext', moduleResolution: 'Bundler', allowJs: true, noEmit: true, paths: { '@/*': ['./src/*'], '@other/*': ['../fe/*'] }, types: [] }, include: ['apps/**/*', 'src/in/**/*'] });
const treeOf = (t: Parameters<typeof archFixture>[0], files: FileMap) => {
  const root = archFixture(t, { files: { 'tsconfig.json': tsconfig, ...files } });
  return treeReader(ts).side(loadArchitectureConfig(root));
};
const said = (at: number): string => { const { line, column } = placeOf(at); return `${line}:${column}`; };
const read = (text: string, name = 'a.ts'): Skeleton => skeletonReader(ts)(name, text);

test('every form of an import leads where the compiler leads it, and what leads nowhere is a finding', (t) => {
  const tree = treeOf(t, {
    'src/in/a.ts': [
      "import './b.js';", "import type { T } from '@/out/typeonly';", "import x from './data.json';", "const r = require('../out/required');", "type I = import('../out/importtype').I;",
      "const d = import('../out/dynamic');", "import { q } from '../out/folder';", "import '../out/__generated__/none';", "import './missing';", "import './missing.css';", "import 'nopackage';", "import '@/nothing';",
      "import { z } from '@other/z';", "import '../../../root';", "import './a';", "export * from './b';", 'import(`../out/${x}`);', 'import(`../msg/${x}.json`);', "import { u, type V } from '../out/mixed';",
      "import {} from '../out/empty';", "import './b.js';", "declare module '../out/augmented' { interface A {} }", '',
    ].join('\n'),
    'src/in/ref.ts': '/// <reference path="../out/referenced.ts" />\nexport {};\n',
    'src/in/a.spec.ts': "import '../out/onlyspec';\n",
    'src/in/js.js': "const x = require('../out/jsrequired'); module.exports = x;\n",
    'src/in/shadow.ts': "function f(require: (s: string) => void) { require('./b'); }\nrequire(process.env.X);\nexport { f };\n",
    ...Object.fromEntries(['typeonly', 'required', 'importtype', 'dynamic', 'folder/index', 'referenced', 'onlyspec', 'jsrequired', 'mixed', 'empty', 'augmented', 'never'].map(name => [`src/out/${name}.ts`, OUT])),
    'src/in/b.ts': 'export const b = 1;\n', 'src/in/data.json': '{}', 'src/msg/vi.json': '{}', '../fe/z.ts': 'export const z = 1;\n', '../root.ts': 'export {};\n',
  });
  // `required`, asked for by `require` in a TypeScript file, `augmented` and `never` are no part of the program.
  assert.deepEqual([...tree.files.keys()].filter(file => file.startsWith('src/out/')).map(file => file.slice(8, -3)), ['dynamic', 'empty', 'folder/index', 'importtype', 'jsrequired', 'mixed', 'onlyspec', 'referenced', 'typeonly']);
  assert.deepEqual([...tree.beside.keys()], ['src/in/a.spec.ts']);
  assert.deepEqual(tree.links.map(link => `${link.from.slice(7)} ${said(link.at)} ${link.to.slice(4)}${link.runtime ? '' : ' erased'}${link.reexport ? ' passed on' : ''}`), [
    'a.ts 1:8 in/b.ts', 'a.ts 2:24 out/typeonly.ts erased', 'a.ts 5:17 out/importtype.ts erased', 'a.ts 6:18 out/dynamic.ts', 'a.ts 7:19 out/folder/index.ts', 'a.ts 16:15 in/b.ts passed on',
    'a.ts 19:27 out/mixed.ts', 'a.ts 20:16 out/empty.ts erased', 'a.ts 21:8 in/b.ts', 'js.js 1:19 out/jsrequired.ts',
  ]);
  assert.deepEqual(tree.errors.map(error => `${error.ruleId} ${String(error.path).slice(7)} ${String(error.line)}:${String(error.column)}`).sort(), [
    'ARCH_DYNAMIC_DEPENDENCY_UNPROVEN a.ts 17:1', 'ARCH_DYNAMIC_DEPENDENCY_UNPROVEN shadow.ts 2:1', 'ARCH_INTERNAL_IMPORT_OUTSIDE a.ts 13:19', 'ARCH_INTERNAL_IMPORT_OUTSIDE a.ts 14:8',
    'ARCH_INTERNAL_IMPORT_UNRESOLVED a.ts 12:8', 'ARCH_INTERNAL_IMPORT_UNRESOLVED a.ts 9:8',
  ]);
});

test('a file belongs to the deepest project around it, and one that cannot be read is a finding', (t) => {
  const inner = JSON.stringify({ compilerOptions: { module: 'ESNext', moduleResolution: 'Bundler', noEmit: true, paths: { '@/*': ['./own/*'] }, types: [] }, include: ['**/*'] });
  const tree = treeOf(t, {
    'src/in/one.ts': 'export const one = ;\n', 'apps/core/tsconfig.json': inner, 'apps/core/package.json': JSON.stringify({ name: '@fixture/core', private: true }),
    'apps/core/src/uses.ts': "import { own } from '@/own';\nexport const v = own;\n", 'apps/core/own/own.ts': 'export const own = 1;\n',
  });
  assert.deepEqual(tree.links.map(link => `${link.from} -> ${link.to}`), ['apps/core/src/uses.ts -> apps/core/own/own.ts']);
  assert.deepEqual(tree.errors.map(error => `${error.ruleId} ${error.message}`), ['ARCH_SYNTAX_INVALID Expression expected.']);
});

test('a name is followed through lists, stars, defaults and namespaces, and a ring of stars ends', (t) => {
  const tree = treeOf(t, {
    'src/in/a.ts': "export default function Foo() {}\nexport { late, late as again };\nconst late = 1;\nexport const { z, p: { deep } } = { z: 1, p: { deep: 2 } };\n",
    'src/in/b.ts': "import X from './a';\nexport { X as default };\nexport * as all from './a';\nexport * from './c';\n",
    'src/in/c.ts': "export * from './b';\nexport * from './a';\nexport { Injectable as Service } from '@nestjs/common';\nexport const own = 1;\n",
    'src/in/d.ts': "import * as c from './c';\nimport * as nest from '@nestjs/common';\nexport default { c, nest };\n",
  });
  const { names } = tree;
  const end = (found: ReturnType<typeof names.exported>): string => {
    if (!found) return 'nothing';
    if (found.is === 'package') return `${found.name} of ${found.specifier}`;
    return found.is === 'declared' ? `${found.name}@${found.file.slice(7)}` : `${found.is}@${found.file.slice(7)}`;
  };
  assert.deepEqual(['default', 'late', 'again', 'z', 'deep', 'Foo'].map(name => end(names.exported('src/in/a.ts', name))), ['Foo@a.ts', 'late@a.ts', 'late@a.ts', 'z@a.ts', 'deep@a.ts', 'nothing']);
  assert.deepEqual(['default', 'all', 'own', 'late', 'Service', 'none'].map(name => end(names.exported('src/in/b.ts', name))), ['Foo@a.ts', 'module@a.ts', 'own@c.ts', 'late@a.ts', 'Injectable of @nestjs/common', 'nothing']);
  assert.equal(end(names.exported('src/in/d.ts', 'default')), 'value@d.ts');
  const written = (text: string): string => { const answer = names.written('src/in/d.ts', text); return answer ? [end(answer.found), ...answer.rest].join(' . ') : 'nothing'; };
  assert.deepEqual(['c.own.x', 'nest.Module', 'c', 'Map'].map(written), ['own@c.ts . x', 'Module of @nestjs/common', 'module@c.ts', 'nothing']);
  assert.deepEqual([...names.exportsOf('src/in/c.ts')].sort(), ['Service', 'again', 'all', 'deep', 'late', 'own', 'z']);
});

test('a class keeps its base, decorators, members and constructor, and nothing of a body', () => {
  const { declarations } = read([
    '@Injectable()', 'export abstract class A<T> extends Base<T, "x"> implements B {', '  static readonly limit = 3;', '  #own?: string;', '  constructor(@Inject(TOKEN) private readonly db: Db.Pool, size = 2) { super(); this.go(); }',
    '  protected override async process(command: Command): Promise<readonly string[]> { return secret(command); }', '}',
  ].join('\n'));
  const [item] = declarations;
  assert.ok(item?.is === 'class' && declarations.length === 1);
  const { decorators, members, ...rest } = item.class;
  assert.deepEqual(decorators?.map(({ name, args }) => ({ name, args })), [{ name: 'Injectable', args: [] }]);
  assert.deepEqual({ ...rest, at: said(rest.at), extends: { ...rest.extends, value: 0 } }, {
    name: 'A', at: '1:1', abstract: true, types: ['T'], extends: { value: 0, args: [{ is: 'name', name: 'T' }, { is: 'literal', value: 'x' }] }, implements: [{ is: 'name', name: 'B' }],
  });
  assert.deepEqual(members.map(({ name, form, access, body }) => [name, form, access, body]), [['limit', 'property', undefined, undefined], ['#own', 'property', undefined, undefined], ['constructor', 'constructor', undefined, true], ['process', 'method', 'protected', true]]);
  const [db, size] = members[2]?.parameters ?? [];
  assert.deepEqual([db?.name, db?.type, db?.access, db?.readonly, db?.decorators?.[0]?.name], ['db', { is: 'name', name: 'Db.Pool' }, 'private', true, 'Inject']);
  assert.equal(size?.value?.is === 'literal' && size.value.value, 2);
  assert.deepEqual([members[3]?.override, members[3]?.type], [true, { is: 'name', name: 'Promise', args: [{ is: 'array', of: { is: 'basic', name: 'string' }, readonly: true }] }]);
  assert.ok(!JSON.stringify(item).includes('secret'));
});

test('a static method of a @Module class keeps what the return at its end gives, and no other body does', () => {
  const body = "{ const imports = secret(); if (imports) { return early; } return { module: A, imports, exports: [B] }; }";
  const givesOf = (text: string): readonly unknown[] => read(text).declarations.flatMap(item => (item.is === 'class' ? item.class.members : [])).map(({ gives }) => (gives?.is === 'object' ? gives.entries.map(({ name, value }) => [name, value.is]) : null));
  const kept = [['module', 'name'], ['imports', 'name'], ['exports', 'array']];
  assert.deepEqual(givesOf(`@Module({})\nexport class A { static register() ${body}\n own() ${body}\n static off() { return a; go(); } }`), [kept, null, null]);
  assert.deepEqual(givesOf(`@Injectable()\nexport class A { static register() ${body} }`), [null]);
  assert.ok(!JSON.stringify(read(`@Module({})\nexport class A { static register() ${body} }`)).includes('secret'));
});

test('values and types written outside a body are kept, a namespace import with what it is asked for', () => {
  const skeleton = read([
    '"use client";', 'import * as z from "zod";', 'import * as whole from "whole";', 'export const S = z.object({ a: z.string() });', 'send(whole);',
    'export const { Module: M, OPTIONS } = defineModule<Options>({ name: "x", list: [A, ...B], of: () => A });', 'export enum E { A = "a", B = 2, C }', 'export default M;',
  ].join('\n'), 'a.tsx');
  assert.deepEqual(skeleton.directives, ['use client']);
  assert.deepEqual(skeleton.uses.map(use => use.members), [['object', 'string'], undefined]);
  assert.deepEqual(skeleton.declarations.map(item => [item.is, item.name, item.is === 'variable' ? item.of : undefined]), [['variable', 'S', undefined], ['variable', 'M', 'Module'], ['variable', 'OPTIONS', 'OPTIONS'], ['enum', 'E', undefined]]);
  const made = skeleton.declarations[1];
  assert.ok(made?.is === 'variable' && made.value?.is === 'call');
  assert.deepEqual(made.value.types, [{ is: 'name', name: 'Options' }]);
  const [options] = made.value.args;
  assert.ok(options?.is === 'object');
  assert.deepEqual(options.entries.map(entry => [entry.name, entry.value.is]), [['name', 'literal'], ['list', 'array'], ['of', 'function']]);
  const kept = skeleton.declarations[3];
  assert.deepEqual(kept?.is === 'enum' && kept.members.map(member => [member.name, member.value]), [['A', 'a'], ['B', 2], ['C', 3]]);
  assert.deepEqual(skeleton.lists?.map(({ name, as }) => [name, as]), [['M', 'default']]);
});

test('a file read twice by two projects is one read', (t) => {
  const root = archFixture(t, { files: { 'src/a.ts': 'export const a = 1;\n' } });
  const reader = treeReader(ts);
  const { files } = reader.side(loadArchitectureConfig(root));
  reader.side(loadArchitectureConfig(root));
  assert.equal(reader.read.files, files.size);
});
