// This package keeps its own copy of the CLI's test for the harness checkout (stack/local-peers.mts): both answer alike on every shape.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isHarnessCheckout } from '../stack/local-peers.mjs';

// Read by URL, not by a static import: the CLI's source is no part of this package's program.
const cli = (await import(new URL('../../../cli/src/shared/harness-checkout.ts', import.meta.url).href)) as { isHarnessCheckout: (root: string) => boolean };

const RUNTIME = '{ "kind": "runtime" }';
/** The files of each shape, and whether it is a checkout. */
const SHAPES: readonly (readonly [Readonly<Record<string, string>>, boolean])[] = [
  [{ 'cli/package.json': '{}', 'hfs.json': RUNTIME }, true],
  [{}, false],
  [{ 'hfs.json': RUNTIME }, false],
  [{ 'cli/package.json': '{}' }, false],
  [{ 'cli/package.json': '{}', 'hfs.json': '{ "kind": "app" }' }, false],
];

test('the copy of this package and the CLI agree: a checkout holds the CLI and declares itself the runtime, and nothing else makes one', (t) => {
  const top = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-checkout-'));
  t.after(() => fs.rmSync(top, { recursive: true, force: true }));
  SHAPES.forEach(([files, checkout], index) => {
    const root = path.join(top, String(index));
    fs.mkdirSync(root);
    for (const [file, text] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
      fs.writeFileSync(path.join(root, file), text);
    }
    assert.equal(isHarnessCheckout(root), checkout, JSON.stringify(files));
    assert.equal(cli.isHarnessCheckout(root), checkout, JSON.stringify(files));
  });
});
