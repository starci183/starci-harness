// tree-texts.spec.mts - in a run a file is read from the disk once; outside one, and for what a run does not hold, the disk answers.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { mkdtemp } from '../../../test/helpers/tmpdir.mjs';
import { currentTexts, fileText, heldText, shareTexts, TreeTexts, withTexts } from './tree-texts.mjs';

const LONG = 'a long line\n'.repeat(20_000);

const tree = (t: TestContext) => {
  const root = mkdtemp(t, 'starci-tree-texts-'), at = (file: string): string => path.join(root, file);
  const files: Record<string, string | Buffer> = { 'a.ts': '// một\n', 'long.txt': LONG, 'mark.txt': '\uFEFFmarked', 'picture.png': Buffer.from([137, 80, 0, 1]) };
  for (const [file, text] of Object.entries(files)) fs.writeFileSync(at(file), text);
  return { root, at, shared: shareTexts(root, [...Object.keys(files), 'gone.ts']) };
};

test('a file is read once in a run, whichever caller asks first, and from the disk again after it', async (t) => {
  const { at, shared } = tree(t);
  await withTexts(new TreeTexts(shared), () => {
    assert.equal(fileText(at('a.ts')), '// một\n');
    fs.writeFileSync(at('a.ts'), '// two\n');
    assert.equal(heldText(at('a.ts')), '// một\n');
  });
  // Another caller over the same memory, as another thread is.
  await withTexts(new TreeTexts(shared), () => { assert.equal(heldText(at('a.ts')), '// một\n'); });
  assert.equal(heldText(at('a.ts')), undefined);
  assert.equal(fileText(at('a.ts')), '// two\n');
});

test('what a run says of a file is what the disk says', async (t) => {
  const { at, shared } = tree(t);
  await withTexts(new TreeTexts(shared), () => {
    assert.equal(heldText(at('long.txt')), undefined, 'a long file is not held');
    assert.equal(heldText(at('picture.png')), null, 'a picture is no text');
    assert.equal(heldText(at('gone.ts')), null);
    assert.equal(heldText(at('unlisted.ts')), undefined);
    for (const file of ['a.ts', 'long.txt', 'mark.txt', 'picture.png']) assert.equal(fileText(at(file)), fs.readFileSync(at(file), 'utf8'), file);
    assert.throws(() => fileText(at('gone.ts')), { code: 'ENOENT' });
  });
});

test('a run that fails leaves no texts behind', async (t) => {
  const { shared } = tree(t);
  await assert.rejects(withTexts(new TreeTexts(shared), () => { throw new Error('a rule broke'); }), /a rule broke/);
  assert.equal(currentTexts(), null);
});
