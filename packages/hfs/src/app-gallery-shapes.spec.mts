// R395, the gallery by shape (rules/gallery-shapes.mts, PROJECT-GALLERY-11): what a shape.yaml must be, and that every block is in a record once the app keeps them.
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { galleryParams } from '../runtime/scripts/hfs/gallery.mjs';
import { shapeFindings, shapeRecordProblems } from '../runtime/scripts/hfs/rules/gallery-shapes.mjs';

const ANY = { exists: () => true, screen: () => true };
const record = (shapes: string, head = 'schema: 1\nkind: block\ntitle: Đơn\nsource: a\nscreen: checkout/order\n'): string => `${head}shapes:\n${shapes}`;
const WAITING = '  - {id: waiting, title: Chờ, parts: [mã QR, nút Huỷ], loading: true}\n';
const problems = (shapes: string, world = ANY): string => shapeRecordProblems(record(shapes), 'block', world).join('; ');

test('a well-formed record has no problem', () => {
  assert.equal(problems(`${WAITING}  - {id: closed, title: Đóng, parts: [câu báo], covers: [hết hạn, đã huỷ], widths: [390]}\n`), '');
});

test('two shapes of the same parts are one shape, in any order', () => {
  assert.match(problems(`${WAITING}  - {id: paying, title: Đang trả, parts: [Nút Huỷ, mã QR]}\n`), /paying has the same parts as waiting: they are one shape/u);
});

test('loading and a failed read are no shapes', () => {
  for (const id of ['loading', 'order-loading', 'error', 'read-failed', 'not-found']) assert.match(problems(`${WAITING}  - {id: ${id}, title: X, parts: [y]}\n`), /are no shapes/u, id);
  assert.equal(problems(`${WAITING}  - {id: failed-runs, title: X, parts: [y]}\n`), '', 'a list of failed runs is a shape of its own');
});

test('a block or a page says whether it loads; a layout and an overlay need not', () => {
  const mute = '  - {id: waiting, title: Chờ, parts: [x]}\n';
  assert.match(problems(mute), /says nowhere whether it loads/u);
  assert.deepEqual(shapeRecordProblems(record(mute, 'schema: 1\nkind: layout\ntitle: Khung\nsource: a\nscreen: home/today\n'), 'layout', ANY), []);
});

test('what a record names must exist, and a typo in a key is named', () => {
  assert.match(problems(WAITING, { exists: () => false, screen: () => false }), /a does not exist.*screen checkout\/order, which the gallery does not have/u);
  assert.match(problems('  - {id: waiting, title: Chờ, part: [x], loading: false}\n'), /unknown keys part; waiting has no parts/u);
  assert.match(shapeRecordProblems('- a', 'block', ANY).join(), /is not a map/u);
  assert.match(shapeRecordProblems(record(WAITING), 'page', ANY).join(), /needs kind: page/u);
});

/** A repository with two blocks and what `files` adds. */
function repo(t: TestContext, files: Record<string, string>): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-shapes-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const all: Record<string, string> = { 'fe/apps/web/src/components/blocks/Order/index.tsx': '', 'fe/apps/web/src/components/blocks/OrderQr/index.tsx': '', 'gallery/screens/checkout/order.state.json': '{}', ...files };
  for (const [file, body] of Object.entries(all)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), body);
  }
  return root;
}
const codes = (root: string): string[] => shapeFindings(root, galleryParams()).map((finding) => finding.code);
const ORDER = record(WAITING, 'schema: 1\nkind: block\ntitle: Đơn\nsource: fe/apps/web/src/components/blocks/Order\nscreen: checkout/order\n');

test('an app with no shapes is outside the rule; with one, every block is in a record', (t) => {
  assert.deepEqual(codes(repo(t, {})), []);
  const root = repo(t, { 'gallery/shapes/blocks/Order/shape.yaml': ORDER });
  const [missing, ...rest] = shapeFindings(root, galleryParams());
  assert.equal(missing?.code, 'HFS_APP_GALLERY_SHAPE_MISSING');
  assert.match(missing?.message ?? '', /1 block in no record .*"OrderQr"/u);
  assert.deepEqual(rest, []);
  assert.deepEqual(codes(repo(t, { 'gallery/shapes/blocks/Order/shape.yaml': ORDER.replace('screen:', 'with: [fe/apps/web/src/components/blocks/OrderQr]\nscreen:') })), [], 'a part goes under `with`');
});

test('a folder of no kind and a thing with no record are named', (t) => {
  const root = repo(t, { 'gallery/shapes/sheets/Order/shape.yaml': ORDER, 'gallery/shapes/overlays/Cancel/open.1440.png': '' });
  assert.deepEqual(codes(root), ['HFS_APP_GALLERY_SHAPE_INVALID', 'HFS_APP_GALLERY_SHAPE_INVALID', 'HFS_APP_GALLERY_SHAPE_MISSING']);
});
