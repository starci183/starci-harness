// proves: FE_SLOT_FILE_ROLE
// The two files of a shape record (contexts/app/brand.md) in the slot manifest: `shape.yaml` and `shape.json` stand beside the component of a block, page,
// layout or overlay, never beside a route; those four folders are asked for `shape.yaml`, never for `shape.json`; the gallery site is fe/gallery and no slot of a root gallery holds a record or a sample.
import test from 'node:test';
import assert from 'node:assert/strict';
import { allowsFile } from './allows.mjs';
import { loadSlotManifest, openHfs } from './slots.mjs';
import { APP } from '../../../../test/helpers/hfs-cli-fixture.mjs';
import { fileURLToPath } from 'node:url';
import { requiredFileApplies } from './slot-required.mjs';

const resolver = openHfs({ root: fileURLToPath(new URL('../../..', import.meta.url)), declaration: structuredClone(APP) });
const allowed = (file: string): boolean | undefined => allowsFile(resolver, file)?.allowed;

test('a component, page, layout and overlay folder may hold shape.yaml and shape.json', () => {
  for (const folder of [
    'fe/apps/web/src/components/blocks/TeamChat', 'fe/apps/web/src/features/pages/HomePage', 'fe/apps/web/src/features/layouts/AppLayout',
    'fe/apps/web/src/features/overlays/EditorOverlay',
  ]) {
    for (const name of ['shape.yaml', 'shape.json']) assert.equal(allowed(`${folder}/${name}`), true, `${folder}/${name}`);
  }
});

test('a route folder holds none: the record of what it mounts stands with the feature', () => {
  for (const folder of ['fe/apps/web/src/app', 'fe/apps/web/src/app/[locale]', 'fe/apps/web/src/app/[locale]/(pages)/about']) {
    for (const name of ['shape.yaml', 'shape.json']) assert.equal(allowed(`${folder}/${name}`), false, `${folder}/${name}`);
  }
});

test('a page, layout, overlay and block is asked for its shape.yaml and never for shape.json; nothing below a block is asked', () => {
  const asked = (file: string) => resolver.requiredFiles(file).filter((required) => /\/shape\.(?:yaml|json)$/u.test(required));
  for (const folder of [
    'fe/apps/web/src/components/blocks/TeamChat', 'fe/apps/web/src/features/pages/HomePage', 'fe/apps/web/src/features/layouts/AppLayout', 'fe/apps/web/src/features/overlays/EditorOverlay',
  ]) assert.deepEqual(asked(`${folder}/index.tsx`), [`${folder}/shape.yaml`], folder);
  for (const folder of ['components/frames/Shell', 'components/composites/Row', 'components/branches/Disclosure', 'components/leaves/Chip']) {
    assert.deepEqual(asked(`fe/apps/web/src/${folder}/index.tsx`), [], folder);
  }
  assert.deepEqual(asked('fe/apps/web/src/app/[locale]/about/page.tsx'), []);
});

test('no other name stands for them', () => {
  for (const file of ['fe/apps/web/src/components/blocks/TeamChat/shape.yml', 'fe/apps/web/src/components/blocks/TeamChat/shapes.json', 'fe/apps/web/src/app/[locale]/about/shape.ts']) assert.equal(allowed(file), false, file);
});

test('the gallery site is fe/gallery; no slot holds a record or a sample under a root gallery', () => {
  const slot = (file: string) => resolver.classifyPath(file);
  for (const file of ['fe/gallery/package.json', 'fe/gallery/gallery.config.ts', 'fe/gallery/look.json', 'fe/gallery/shared/tasks.json', 'fe/gallery/package-lock.json']) assert.equal(slot(file).status, 'owned', file);
  for (const file of ['gallery/shapes/blocks/One/shape.yaml', 'gallery/data/one.json', 'fe/gallery/vite.config.js', 'fe/gallery/routes.json']) assert.notEqual(slot(file).status, 'owned', file);
  assert.ok(loadSlotManifest().slots.every((entry) => !String(entry.path).includes('gallery/shapes')));
});

test('the modules gallery.config.ts names for an app have a place beside it; any other module has none', () => {
  const status = (file: string) => resolver.classifyPath(file).status;
  for (const file of ['words.ts', 'words-shop.ts', 'providers.tsx', 'providers-shop.tsx']) assert.equal(status(`fe/gallery/${file}`), 'owned', file);
  for (const file of ['helpers.ts', 'words.json', 'providers.ts', 'shop/words.ts']) assert.notEqual(status(`fe/gallery/${file}`), 'owned', file);
});

test('a folder that holds only its record, written before the code, is asked for no index.tsx', () => {
  const folder = 'fe/apps/web/src/components/blocks/TeamChat';
  const target = `${folder}/index.tsx`;
  assert.equal(requiredFileApplies('fe.components', target, [`${folder}/shape.yaml`]), false);
  assert.equal(requiredFileApplies('fe.feature', target, [`${folder}/shape.yaml`, `${folder}/shape.json`]), false);
  assert.equal(requiredFileApplies('fe.components', target, [`${folder}/shape.yaml`, `${folder}/component.tsx`]), true);
});
