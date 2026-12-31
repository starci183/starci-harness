// The molds are judged inside the machine, so its record must move with everything they read. Every step compares the diff run with a `--fresh` one of the same tree.
// Here: the declarations of an installed package.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { writeFiles } from '../test/helpers/hfs-arch-fixture.mjs';
import { app, PLAIN, same } from '../test/helpers/structure-rest-molds.mjs';

test('a declaration of an installed @starci package is part of what the machine rests on', async (t) => {
  const { root } = app(t);
  const at = 'node_modules/@starci/ours';
  writeFiles(root, { [`${at}/package.json`]: JSON.stringify({ name: '@starci/ours', version: '1.0.0', types: 'index.d.ts' }), [`${at}/index.d.ts`]: 'export declare const ours: number;\n' });
  writeFiles(root, { 'package-lock.json': JSON.stringify({ lockfileVersion: 3, packages: { '': {}, [at]: { version: '1.0.0' } } }) });
  writeFiles(path.join(root, 'be'), { [PLAIN]: "import { ours } from '@starci/ours'\nexport class Books { run(): unknown { return ours } }\n" });
  await same(root);
  assert.deepEqual((await same(root)).children, [], 'nothing changed');

  // the same version with other declarations: nothing but the file says it
  writeFiles(root, { [`${at}/index.d.ts`]: 'export declare const ours: string;\n' });
  assert.deepEqual((await same(root)).children, ['machine']);
});
