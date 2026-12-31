// The record gate of a push (contexts/app/brand.md): a pushed commit that holds a page, layout, overlay or block of the web without its `shape.yaml` is refused, by file names
// alone; whether the record is good, or has a `shape.json`, is not asked.
import test from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { main, shapeRefusal } from './shape-gate.mjs';
import { APP } from '../../../test/helpers/hfs-cli-fixture.mjs';
import { git, ZERO } from '../../../test/helpers/pre-push-fixture.mjs';
import { mkdtemp } from '../../../test/helpers/tmpdir.mjs';

const SRC = 'fe/apps/web/src';
const OWNERS = ['components/blocks/TeamChat', 'features/pages/HomePage', 'features/layouts/AppLayout', 'features/overlays/EditorOverlay'].map((folder) => `${SRC}/${folder}`);

/** A repository of the app with one commit of `files`, and that commit. */
function app(t: TestContext, files: readonly string[]): { root: string; sha: string } {
  const root = mkdtemp(t, 'hfs-shape-gate-');
  git(root, 'init', '-q');
  for (const file of ['hfs.json', ...files]) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), file === 'hfs.json' ? JSON.stringify(APP) : '');
  }
  git(root, 'add', '-A');
  git(root, 'commit', '-qm', 'app');
  return { root, sha: git(root, 'rev-parse', 'HEAD') };
}
const code = OWNERS.map((folder) => `${folder}/index.tsx`);
const records = OWNERS.map((folder) => `${folder}/shape.yaml`);

test('a page, layout, overlay or block without its record is refused with the folder named', (t) => {
  for (const lacked of records) {
    const { root, sha } = app(t, [...code, ...records.filter((record) => record !== lacked)]);
    const refusal = shapeRefusal(root, [sha]) ?? '';
    assert.match(refusal, /^HFS_SLOT_REQUIRED_MISSING: the push is refused: 1 of/u);
    assert.ok(refusal.endsWith(`\n  ${lacked}`), refusal);
  }
});

test('all records there is silent: a bare one counts and shape.json is never asked', (t) => {
  const { root, sha } = app(t, [...code, ...records]);
  assert.equal(shapeRefusal(root, [sha]), null);
});

test('a composite, branch, leaf and frame are never asked, and a commit with no web asks nothing', (t) => {
  const below = ['composites/Row', 'branches/Disclosure', 'leaves/Chip', 'frames/Shell'].map((folder) => `${SRC}/components/${folder}/index.tsx`);
  const held = app(t, below);
  assert.equal(shapeRefusal(held.root, [held.sha]), null);
  const none = app(t, ['README.md']);
  fs.rmSync(path.join(none.root, 'hfs.json'));
  assert.equal(shapeRefusal(none.root, [none.sha]), null);
});

/** Runs the hook's body on git's ref lines; answers its exit code and what it said. */
async function hook(root: string, shas: readonly string[]): Promise<{ status: number; said: string }> {
  let said = '';
  const status = await main({
    cwd: root,
    stdin: Readable.from([shas.map((sha) => `refs/heads/dev ${sha} refs/heads/dev ${ZERO}\n`).join('')]),
    stderr: { write: (text: string, done: (error?: Error | null) => void) => { said += text; done(); return true; } },
  });
  return { status, said };
}

test('a deleted ref is ignored and a commit that cannot be read refuses', async (t) => {
  const { root } = app(t, code);
  assert.deepEqual(await hook(root, [ZERO]), { status: 0, said: '' });
  const unread = await hook(root, ['a'.repeat(40)]);
  assert.equal(unread.status, 1);
  assert.match(unread.said, /the shapes could not be read .*refusing the push/u);
});
