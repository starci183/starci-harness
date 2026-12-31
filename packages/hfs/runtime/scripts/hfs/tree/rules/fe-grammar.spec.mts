// fe-grammar.spec.mts - the install and style contract of the Grammar, and the entries product source imports.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import type { FileMap } from '../../../../../test/helpers/hfs-arch-fixture.mjs';
import { judged, said } from '../../../../../test/helpers/tree-fixture.mjs';
import { grammarContractFor } from '../../../lib/grammar-lint.mjs';
import { FE_GRAMMAR_RULES as RULES } from './fe-grammar.mjs';

/** The findings of one code over an app with these files, paths from the fe side. */
const of = (t: TestContext, code: string, files: FileMap, apps?: { name: string; kind: string }[]): string[] => said(judged(t, RULES, { profile: 'fe', files, declaration: { grammar: 'core' }, ...(apps ? { apps } : {}) }).filter(item => item.ruleId === code));
const S = 'apps/web/src';
const contract = grammarContractFor('core');
const exported = (specifier: string): [string, string] => [`.${specifier.slice(contract.package.length)}`, `./dist${specifier.slice(contract.package.length)}`];
const dependencies = Object.fromEntries([contract.package, ...contract.peers].map(name => [name, '1.0.0']));
const app = (sheet: string): FileMap => ({
  '../package.json': JSON.stringify({ private: true, workspaces: ['fe/apps/*'] }),
  'apps/web/package.json': JSON.stringify({ name: '@fixture/web', dependencies }),
  [`${S}/app/globals.css`]: `@import "${sheet}";\n`,
  [`../node_modules/${contract.package}/package.json`]: JSON.stringify({
    name: contract.package, exports: Object.fromEntries([...contract.entries, ...contract.styleEntries, ...contract.themeEntries].map(exported)),
    peerDependencies: Object.fromEntries(contract.peers.map(name => [name, '*'])),
  }),
});
const PAGE = `${S}/modules/utils/a.ts`;
const right = (): FileMap => ({ ...app(contract.styleEntry), [PAGE]: `import { Surface } from '${contract.entry}';\n` });

test('the contract holds, and source imports the selected entries only', (t) => {
  assert.deepEqual(of(t, 'ARCH_GRAMMAR_CONTRACT_INVALID', right()), []);
  assert.deepEqual(of(t, 'ARCH_GRAMMAR_EXPORT_BYPASS', right()), []);
});

test('a missing peer and a deep import are findings', (t) => {
  const wrong = { ...app(`${contract.package}/dist/deep.css`), [PAGE]: `import { Surface } from '${contract.package}/dist/deep';\n` };
  const bare = { ...right(), 'apps/web/package.json': JSON.stringify({ name: '@fixture/web', dependencies: { [contract.package]: '1.0.0' } }) };
  assert.notDeepEqual(of(t, 'ARCH_GRAMMAR_CONTRACT_INVALID', bare), []);
  assert.deepEqual(of(t, 'ARCH_GRAMMAR_EXPORT_BYPASS', wrong), [`ARCH_GRAMMAR_EXPORT_BYPASS ${S}/app/globals.css:1`, `ARCH_GRAMMAR_EXPORT_BYPASS ${PAGE}:1`]);
});
