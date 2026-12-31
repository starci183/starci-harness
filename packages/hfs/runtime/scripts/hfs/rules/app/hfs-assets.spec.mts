// proves: HFS_ASSET_OVERSIZE HFS_ASSET_KIND
import test from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { assetsFindings, DEFAULT_ASSET_BYTES } from './assets.mjs';

const tree = (t: TestContext, files: Record<string, string | number>): string => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-assets-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const [file, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), typeof content === 'number' ? Buffer.alloc(content) : content);
  }
  return dir;
};
const judge = (t: TestContext, files: Record<string, string | number>, extra: { manifest?: unknown } = {}) => assetsFindings({ repoRoot: tree(t, files), files: Object.keys(files), repo: { profile: 'be' }, ...extra });
const forCode = (findings: Array<{ code: string }>, code: string) => findings.filter((finding) => finding.code === code);

test(`HFS_ASSET_OVERSIZE: a binary one byte over the default cap is refused; the exact boundary passes`, (t) => {
  const findings = judge(t, { 'src/assets/fonts/large.ttf': DEFAULT_ASSET_BYTES + 1, 'src/assets/fonts/exact.ttf': DEFAULT_ASSET_BYTES });
  assert.deepEqual(findings.map((finding) => [finding.code, finding.path, finding.bytes, finding.maxBytes]), [
    ['HFS_ASSET_OVERSIZE', 'src/assets/fonts/large.ttf', DEFAULT_ASSET_BYTES + 1, DEFAULT_ASSET_BYTES],
  ]);
  assert.match(findings[0]!.message, /512000-byte per-file/);
  assert.equal(findings[0]!.level, 'error');
});

test(`HFS_ASSET_OVERSIZE: ruleParams.be.assets.bytes and extensions govern other small build-time binaries`, (t) => {
  const findings = judge(t, { 'src/assets/render/over.bin': 17, 'src/assets/render/exact.bin': 16 }, {
    manifest: { ruleParams: { be: { assets: { bytes: 16, extensions: ['bin'] } } } },
  });
  assert.deepEqual(findings.map((finding) => [finding.code, finding.path]), [['HFS_ASSET_OVERSIZE', 'src/assets/render/over.bin']]);
  assert.equal(findings[0]!.maxBytes, 16);
});

test(`HFS_ASSET_KIND: ordinary media elsewhere in the back end, music and video are refused`, (t) => {
  // a picture or a video beside the code is HFS_STATIC_ASSET_OUTSIDE_STATICS's line, not a second one here
  assert.deepEqual(judge(t, { 'src/modules/domain/catalog/photo.PNG': 'image', 'src/tests/fixtures/sample.mp4': 'video' }), []);
  const files = { 'docs/demo.mp3': 'audio', 'src/assets/audio/sound.ogg': 'audio' };
  const findings = judge(t, files);
  assert.deepEqual(findings.map((finding) => [finding.code, finding.path]), Object.keys(files).map((file) => ['HFS_ASSET_KIND', file]));
  assert.ok(findings.every((finding) => finding.level === 'error'));
});

test(`HFS_ASSET_KIND: the build-time allowlist and the per-kind folder are enforced`, (t) => {
  const files = { 'src/assets/fonts/example.json': '{}', 'src/assets/page/template.html': '<p>copy</p>', 'src/assets/font.ttf': 'font', 'src/assets/uploads/user.png': 'user image' };
  assert.deepEqual(judge(t, files).map((finding) => finding.path), Object.keys(files));
});

test(`HFS_ASSET_KIND: small fonts, watermarks and the declared docs-media formats pass`, (t) => {
  const files = { 'src/assets/fonts/example.ttf': 16, 'src/assets/fonts/nested/example.WOFF2': 16, 'src/assets/watermarks/logo.png': 'image', 'src/assets/watermarks/logo.svg': '<svg/>', 'docs/guides/diagram.png': 'image', 'docs/guides/diagram.svg': '<svg/>', 'docs/guides/diagram.webp': 'image', 'docs/guides/datasets/diagram.png': 'image', 'docs/guides/weights/diagram.svg': '<svg/>', 'docs/guides/checkpoints/diagram.webp': 'image' };
  assert.deepEqual(judge(t, files), []);
});

test(`HFS_ASSET_KIND: model weights and datasets are refused outside assets, including compressed artifacts`, (t) => {
  const files = { 'src/modules/integrations/ai/model/weights.ONNX': 'model', 'src/modules/integrations/ai/model/model.bin': 'model', 'src/models/resnet.bin': 'model', 'src/modules/integrations/ai/model/resnet.bin.gz': 'model', 'src/models/model.safetensors.gz': 'model', 'src/models/model.gguf.zip': 'model', 'src/models/resnet.keras': 'model', 'src/models/resnet.caffemodel': 'model', 'src/data/samples.parquet.gz': 'dataset', 'src/datasets/rows.csv': 'dataset', 'src/dataset/records.json': '{}', 'src/training-data/rows.tsv': 'dataset', 'docs/guides/datasets/samples.parquet': 'dataset' };
  assert.deepEqual(judge(t, files).map((finding) => [finding.code, finding.path]), Object.keys(files).map((file) => ['HFS_ASSET_KIND', file]));
});

test(`HFS_ASSET_KIND: clients, dataset capability source, ordinary CSV fixtures and templates remain legal`, (t) => {
  const files = { 'src/modules/integrations/ai/model/response.type.ts': 'export interface Response {}', 'src/modules/integrations/uploads/upload.client.ts': 'export class UploadClient {}', 'src/modules/domain/datasets/dataset.service.ts': 'export class DatasetService {}', 'src/datasets/README.md': 'Document external dataset location.', 'src/tests/fixtures/response.csv': 'id,name\n1,a', 'src/modules/domain/mail/mail.templates.ts': "export const TEMPLATE = '<p>Hello</p>';" };
  assert.deepEqual(judge(t, files), []);
});

test(`HFS_ASSET_KIND: an extension override cannot permit user media, model weights or datasets`, (t) => {
  const files = { 'src/assets/media/demo.mp4': 'media', 'src/assets/models/demo.onnx': 'model', 'src/assets/data/demo.parquet': 'dataset' };
  const findings = judge(t, files, { manifest: { ruleParams: { be: { assets: { bytes: 64, extensions: ['.mp4', '.onnx', '.parquet'] } } } } });
  assert.deepEqual(findings.map((finding) => finding.code), ['HFS_ASSET_KIND', 'HFS_ASSET_KIND', 'HFS_ASSET_KIND']);
});

test(`HFS_ASSET_OVERSIZE HFS_ASSET_KIND: only files and inScope paths are judged, without root or FE duplicates`, (t) => {
  const files = { 'src/assets/fonts/large.ttf': DEFAULT_ASSET_BYTES + 1, 'src/media/video.mp3': 'media' };
  const repoRoot = tree(t, files);
  const context = { repoRoot, files: Object.keys(files), repo: { profile: 'be' } };
  assert.deepEqual(assetsFindings({ ...context, files: [] }), []);
  assert.deepEqual(assetsFindings({ ...context, inScope: () => false }), []);
  assert.deepEqual(assetsFindings({ ...context, files: ['src/assets/fonts/missing.ttf'] }), []);
  assert.deepEqual(assetsFindings({ ...context, repo: { profile: 'app' }, isRoot: true }), []);
  assert.deepEqual(assetsFindings({ ...context, repo: { profile: 'fe' } }), []);
  assert.deepEqual(assetsFindings({ ...context, inScope: (file: string) => file.endsWith('.mp3') }).map((finding) => finding.code), ['HFS_ASSET_KIND']);
});

test('HFS_ASSET_OVERSIZE: maxBytes is supported', (t) => {
  const files = { 'src/assets/fonts/font.ttf': 9 };
  assert.equal(forCode(judge(t, files, { manifest: { ruleParams: { be: { assets: { maxBytes: 8 } } } } }), 'HFS_ASSET_OVERSIZE').length, 1);
  assert.deepEqual(judge(t, files, { manifest: { ruleParams: { be: { assets: { maxBytes: 10 } } } } }), []);
});

test('HFS_ASSET_KIND: backslash paths and uppercase media extensions are normalized', (t) => {
  const findings = assetsFindings({ repoRoot: tree(t, {}), files: ['src\\media\\clip.MP3'], repo: { profile: 'be' } });
  assert.deepEqual(findings.map((finding) => [finding.code, finding.path]), [['HFS_ASSET_KIND', 'src/media/clip.MP3']]);
});

test(`HFS_ASSET_KIND: a package fixture holds its own media`, (t) => {
  assert.deepEqual(judge(t, { 'src/tests/fixtures/e2e/packages/shop/src/shop.svg': 'image' }), []);
});
