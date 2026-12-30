// proves: FE_ENV_OWNER, FE_SERVER_ACTION_FORBIDDEN
// A selected run judges a named front-end file of a root package and of the side, as the whole gate does.
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { archFixture, writeFiles } from '../../../../test/helpers/hfs-arch-fixture.mjs';
import { residentCheck } from '../../../../src/main.mjs';

const BAD = 'export const url = process.env.API_URL\nexport async function save() { "use server"; return 1 }\n';

test('a selected run judges a named file of a root package and of the side', async (t) => {
  const SIDE = 'apps/web/src/components/blocks/Feed/index.tsx';
  const side = archFixture(t, { profile: 'fe', files: { [SIDE]: BAD, 'tsconfig.json': JSON.stringify({ compilerOptions: { jsx: 'preserve', noEmit: true, types: [] }, include: ['apps/**/*'] }) }, declaration: { grammar: 'core' } });
  const root = path.dirname(side);
  const compiler = createRequire(import.meta.url).resolve('typescript');
  writeFiles(root, {
    '.gitignore': 'node_modules\n',
    'package.json': JSON.stringify({ name: 'fixture', private: true, workspaces: ['packages/*'] }),
    'packages/tools/package.json': JSON.stringify({ name: '@fixture/tools' }),
    'packages/tools/src/view.tsx': BAD,
    'node_modules/typescript/package.json': JSON.stringify({ name: 'typescript', version: '5.9.3', main: 'index.js' }),
    'node_modules/typescript/index.js': `module.exports = require(${JSON.stringify(compiler)});\n`,
  });
  execFileSync('git', ['add', '-A'], { cwd: root });
  const tracked = execFileSync('git', ['ls-files'], { cwd: root, encoding: 'utf8' }).split('\n').filter(Boolean);
  for (const file of [`fe/${SIDE}`, 'packages/tools/src/view.tsx']) {
    const { findings } = await residentCheck(root, 'hfs', [file], tracked);
    const mine = findings.filter((item) => item.code === 'FE_ENV_OWNER' || item.code === 'FE_SERVER_ACTION_FORBIDDEN');
    assert.deepEqual(mine.map((item) => [item.code, item.path]).sort(), [['FE_ENV_OWNER', file], ['FE_SERVER_ACTION_FORBIDDEN', file]], file);
  }
});
