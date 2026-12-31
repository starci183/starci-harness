// proves: FE_I18N_PLACEMENT
// The next-intl stack is the package @starci/next-i18n: a starter's front end depends on it at its pin, describes its languages with
// defineI18n and builds its proxy, request config and locale read through it, no source of the starter calls a next-intl layer builder,
// the i18n concern of the stack names it, and `fe-i18n-placement` names the rule that refuses an app's own stack.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { LockResult } from './app.mjs';
import { bundledPresets } from '../managed/index.mjs';
import { scaffoldApp } from './app.mjs';
import { init } from '../runtime/scripts/api/git/init.mjs';
import { mkdtemp } from '../test/helpers/tmpdir.mjs';
import { specPins } from '../test/helpers/spec-pins.mjs';

const REPOSITORY = path.resolve(import.meta.dirname, '..', '..', '..');

const lockedOk = (root: string): LockResult => {
  fs.writeFileSync(path.join(root, 'package-lock.json'), '{}\n');
  return { ok: true };
};

const starter = (t: Parameters<typeof mkdtemp>[0]) =>
  scaffoldApp({ name: 'demo', into: mkdtemp(t, 'hfs-next-i18n-'), harness: { version: '1.1.0-alpha.3' }, pins: specPins({ version: '1.1.0-alpha.3' }), presets: bundledPresets(), lock: lockedOk, initGit: init }).root;

const read = (root: string, ...parts: string[]): string => fs.readFileSync(path.join(root, ...parts), 'utf8').replace(/^\uFEFF/, '');

const manifest = (root: string, ...parts: string[]) => JSON.parse(read(root, ...parts));

/** Every `.ts` and `.tsx` source under a folder, as [relative path, text]. */
const sources = (dir: string): Array<[string, string]> =>
  fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile() && /\.tsx?$/u.test(entry.name))
    .map((entry) => { const file = path.join(entry.parentPath, entry.name); return [path.relative(dir, file), fs.readFileSync(file, 'utf8')]; });

const STACK_BUILDERS = /\b(?:defineRouting|createNavigation|getRequestConfig|createMiddleware)\s*\(/u;

test('the starter describes its languages with defineI18n and builds the proxy, request config and locale read through @starci/next-i18n', (t) => {
  const root = starter(t);
  const pin = specPins()['@starci/next-i18n'];
  assert.ok(pin, 'the pins name @starci/next-i18n');
  const web = path.join(root, 'fe', 'apps', 'web');
  assert.equal(manifest(root, 'fe', 'apps', 'web', 'package.json').dependencies['@starci/next-i18n'], pin.version);
  assert.match(read(web, 'src', 'modules', 'i18n', 'routing.ts'), /defineI18n\(/u);
  assert.match(read(web, 'src', 'proxy.ts'), /createProxy\(i18n\)/u);
  assert.match(read(web, 'src', 'modules', 'i18n', 'request.ts'), /createRequestConfig\(i18n/u);
  assert.match(read(web, 'src', 'app', '[locale]', 'layout.tsx'), /createReadLocaleSegment\(i18n\)/u);
  for (const [file, text] of sources(path.join(web, 'src'))) assert.doesNotMatch(text, STACK_BUILDERS, file);
});

test('`fe-i18n-placement` lists the rule that refuses an app-built stack, and the i18n concern of the stack names the package', () => {
  const i18nRule = fs.readFileSync(path.join(REPOSITORY, 'packages', 'hfs', 'catalog', 'rule', 'fe', 'fe-i18n-placement.yaml'), 'utf8');
  assert.match(i18nRule, /id: i18n-stack-in-one-module/u);
  assert.match(i18nRule, /@starci\/next-i18n/u);
  const stack = fs.readFileSync(path.join(REPOSITORY, 'packages', 'hfs', 'catalog', 'stack', 'fe.yaml'), 'utf8');
  assert.match(stack, /packages: \[next-intl, '@starci\/next-i18n'\]/u);
});
