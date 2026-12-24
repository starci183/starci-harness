// This package keeps its own copy of the CLI's test for the harness checkout (stack/local-peers.mts): both answer alike on every shape.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isHarnessCheckout } from '../stack/local-peers.mjs';

// Read by URL, not by a static import: the CLI's source is no part of this package's program.
const cli = (await import(new URL('../../../cli/src/shared/harness-checkout.ts', import.meta.url).href)) as { isHarnessCheckout: (root: string) => boolean };

const MARKERS = ['cli/package.json', 'contexts/README.md', 'packages/keep'];

test('the copy of this package and the CLI agree: a checkout has all three markers, and nothing else makes one', (t) => {
  const top = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-checkout-'));
  t.after(() => fs.rmSync(top, { recursive: true, force: true }));
  const shapes = [MARKERS, [], ...MARKERS.map((left) => MARKERS.filter((file) => file !== left)), ['cli/index.js', 'ops/checks.yaml', 'policy/quality.yaml']];
  shapes.forEach((files, index) => {
    const root = path.join(top, String(index));
    fs.mkdirSync(root);
    for (const file of files) {
      fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
      fs.writeFileSync(path.join(root, file), '');
    }
    assert.equal(isHarnessCheckout(root), index === 0, files.join(', '));
    assert.equal(cli.isHarnessCheckout(root), index === 0, files.join(', '));
  });
});
