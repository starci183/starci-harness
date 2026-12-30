// sample-app.mts - the starter app the specs share: `demo`, both sides, the bundled presets, the pins of specPins('1.1.0-alpha.3'), a `{}` lockfile.
// It is scaffolded once per spec run into the run's own temporary folder (.github/scripts/spec-temp.mts) and published by a rename, so spec processes
// that ask at once are safe; every caller gets a copy of its own. A spec that proves the scaffold calls scaffoldApp itself.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { TestContext } from 'node:test';
import { init } from '../../runtime/scripts/api/git/init.mjs';
import { bundledPresets } from '../../managed/index.mjs';
import { scaffoldApp } from '../../scaffold/app.mjs';
import { mkdtemp } from './tmpdir.mjs';
import { specPins } from './spec-pins.mjs';

const HARNESS = { version: '1.1.0-alpha.3' };

const scaffoldInto = (into: string): string =>
  scaffoldApp({
    name: 'demo', into, harness: HARNESS, pins: specPins(HARNESS), presets: bundledPresets(), initGit: init,
    lock: (root) => { fs.writeFileSync(path.join(root, 'package-lock.json'), '{}\n'); return { ok: true }; },
  }).root;

/** The folder that holds the run's one starter, scaffolded by the first caller. */
const published = (): string => {
  const shared = path.join(os.tmpdir(), 'starci-sample-app');
  if (fs.existsSync(shared)) return shared;
  const building = fs.mkdtempSync(path.join(os.tmpdir(), 'starci-sample-building-'));
  scaffoldInto(building);
  try {
    fs.renameSync(building, shared);
  } catch (error) {
    // Another spec process published first.
    if (!fs.existsSync(shared)) throw error;
    fs.rmSync(building, { recursive: true, force: true });
  }
  return shared;
};

/** The root of this caller's own starter, removed after the test `t`. */
export function sampleApp(t: Pick<TestContext, 'after'>): string {
  const into = mkdtemp(t, 'starci-sample-copy-');
  // Outside a run of spec-temp.mts the temporary folder outlives the run, so nothing is shared there.
  if (!path.basename(os.tmpdir()).startsWith('starci-spec-')) return scaffoldInto(into);
  const root = path.join(into, 'demo');
  fs.cpSync(path.join(published(), 'demo'), root, { recursive: true });
  return root;
}
