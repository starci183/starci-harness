// proves: HFS_STATICS_FILE_KIND
// proves: HFS_STATICS_FILE_KIND
// proves: HFS_STATICS_KEY
// proves: HFS_STATICS_KEY
// proves: HFS_STATICS_FILE_SIZE
// proves: HFS_STATICS_FILE_SIZE
// `statics-file-kind`: the shape of statics/ (rules/statics-shape.mts): the kinds, the kebab-case key, the sizes. Each code has a good and a bad fixture.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { staticsShapeFindings, STATICS_WARN_BYTES, STATICS_MAX_BYTES } from '../runtime/scripts/hfs/rules/statics-shape.mjs';

/** An app root holding `files` (path -> text or a byte count), judged as an app root. */
function run(files: Record<string, string | number>): string[] {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'statics-shape-'));
  try {
    for (const [file, body] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
      fs.writeFileSync(path.join(root, file), typeof body === 'number' ? Buffer.alloc(body) : body);
    }
    return staticsShapeFindings({ repoRoot: root, repo: { kind: 'app' }, isRoot: true, all: Object.keys(files) }).map((finding) => `${finding.code}:${finding.level}:${finding.path}`);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
}
const PROMPT = 'model: m\nprompt: a calm empty state\n';

test(`a well-formed statics/ tree is clean`, () => {
  assert.deepEqual(run({ 'statics/.gitkeep': '', 'statics/illustrations/empty/customers-v2.png': 4, 'statics/illustrations/empty/customers-v2.prompt.yaml': PROMPT, 'statics/video/intro.webm': 4 }), []);
  assert.deepEqual(run({ 'statics/.gitkeep': '' }), []);
});

test(`HFS_STATICS_FILE_KIND is a file that is neither media nor a prompt sidecar`, () => {
  assert.deepEqual(run({ 'statics/docs/readme.md': 'x', 'statics/docs/data.json': '{}' }), ['HFS_STATICS_FILE_KIND:error:statics/docs/readme.md', 'HFS_STATICS_FILE_KIND:error:statics/docs/data.json']);
});

test(`HFS_STATICS_FILE_KIND admits the captions of a film, named <film>.<language>.vtt beside it, and no other .vtt`, () => {
  const film = { 'statics/video/intro.webm': 4, 'statics/video/intro.mp4': 4, 'statics/site/tour-v2.mp4': 4, 'statics/site/tour-v2.png': 4, 'statics/site/still.png': 4 };
  const captions = (...files: string[]): string[] => run({ ...film, ...Object.fromEntries(files.map((file) => [file, 'WEBVTT\n'])) });
  assert.deepEqual(captions('statics/video/intro.vi.vtt', 'statics/video/intro.en.vtt', 'statics/site/tour-v2.pt-BR.vtt', 'statics/site/tour-v2.zh-Hant.vtt'), []);
  const refused = ['statics/video/intro.vtt', 'statics/video/intro-vi.vtt', 'statics/video/intro.vi.VTT', 'statics/video/intro.captions.vtt', 'statics/video/outro.vi.vtt', 'statics/site/intro.vi.vtt', 'statics/site/still.vi.vtt'];
  for (const file of refused) assert.deepEqual(captions(file), [`HFS_STATICS_FILE_KIND:error:${file}`]);
});

test(`HFS_STATICS_KEY is a segment that is not lowercase kebab-case, an upper-case extension or a file outside an area folder`, () => {
  assert.deepEqual(run({ 'statics/Illustrations/empty.png': 1 }), ['HFS_STATICS_KEY:error:statics/Illustrations/empty.png']);
  assert.deepEqual(run({ 'statics/art/My_Image.png': 1 }), ['HFS_STATICS_KEY:error:statics/art/My_Image.png']);
  assert.deepEqual(run({ 'statics/art/empty.PNG': 1 }), ['HFS_STATICS_KEY:error:statics/art/empty.PNG']);
  assert.deepEqual(run({ 'statics/empty.png': 1 }), ['HFS_STATICS_KEY:error:statics/empty.png']);
});

test(`HFS_STATICS_FILE_SIZE warns above 2 MiB and fails above 10 MiB`, () => {
  assert.deepEqual(run({ 'statics/art/a.png': STATICS_WARN_BYTES }), []);
  assert.deepEqual(run({ 'statics/art/a.png': STATICS_WARN_BYTES + 1 }), ['HFS_STATICS_FILE_SIZE:warning:statics/art/a.png']);
  assert.deepEqual(run({ 'statics/art/a.png': STATICS_MAX_BYTES + 1 }), ['HFS_STATICS_FILE_SIZE:error:statics/art/a.png']);
});

test(`a repository that is not an app, or a side, is not judged`, () => {
  assert.deepEqual(staticsShapeFindings({ repoRoot: os.tmpdir(), repo: { kind: 'package' }, isRoot: true, all: ['statics/x.md'] }), []);
  assert.deepEqual(staticsShapeFindings({ repoRoot: os.tmpdir(), repo: { kind: 'app' }, isRoot: false, all: ['statics/x.md'] }), []);
});
