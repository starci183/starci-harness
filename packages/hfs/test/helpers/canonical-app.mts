// canonical-app.mts: what the canonical-app specs (managed/canonical-app*.heavy.spec.mts) share: `main` run in process, git in a fixture, and a scaffolded app
// that is made once for a spec file and copied for each case.
import { after } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { main } from '../../src/main.mjs';
import { bundledPresets } from '../../managed/index.mjs';

const HARNESS = { version: '1.1.0-alpha.3' };
const lockedOk = (root: string) => { fs.writeFileSync(path.join(root, 'package-lock.json'), '{}\n'); return { ok: true as const }; };
const tempDir = (prefix: string): string => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
/** A temporary folder of one case, removed when the case ends. */
export const temp = (t: TestContext, prefix: string): string => {
  const dir = tempDir(prefix);
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
};
/** Runs `main` and returns { code, out, err }. */
export async function run(argv: string[], options: NonNullable<Parameters<typeof main>[1]> = {}) {
  let out = '';
  let err = '';
  const code = await main(argv, { harness: HARNESS, lock: lockedOk, stdout: (text) => { out += text; }, stderr: (text) => { err += text; }, ...options });
  return { code, out, err };
}
export const gitEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')));
export const git = (cwd: string, ...args: string[]) => {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', env: gitEnv, windowsHide: true });
  assert.equal(result.status, 0, `git ${args.join(' ')}: ${result.stderr}`);
};
export const files = (dir: string) => fs.readdirSync(dir, { recursive: true }).map((file) => String(file).split(path.sep).join('/')).sort();

const NAME = 'shop';

/** The one scaffold of each shape a spec file asked for: no case runs in it, each gets a copy. */
const made = new Map<string, Promise<string>>();
const originals: string[] = [];
after(() => { for (const dir of originals) fs.rmSync(dir, { recursive: true, force: true }); });

async function scaffoldOnce(shape: string[]): Promise<string> {
  const base = tempDir('hfs-canonical-made-');
  originals.push(base);
  const created = await run(['scaffold', NAME, '--cwd', base, ...shape]);
  assert.equal(created.code, 0, created.err);
  const root = path.join(base, NAME);
  const preset = path.join(root, 'node_modules', '@starci', 'jest-preset');
  fs.mkdirSync(preset, { recursive: true });
  fs.writeFileSync(path.join(preset, 'package.json'), JSON.stringify({ name: '@starci/jest-preset', version: '0.0.0', main: 'index.cjs' }));
  fs.writeFileSync(path.join(preset, 'index.cjs'), `module.exports = { sonarExclusions: () => ${JSON.stringify(bundledPresets().sonarExclusions)} };\n`);
  return root;
}

/** A scaffolded app, the case's own, whose @starci/jest-preset resolves offline to the copy this package ships, so sync renders without an install. */
export async function scaffolded(t: TestContext, shape: string[] = []): Promise<string> {
  const key = shape.join(' ');
  const original = made.get(key) ?? scaffoldOnce(shape);
  made.set(key, original);
  const root = path.join(temp(t, 'hfs-canonical-app-'), NAME);
  fs.cpSync(await original, root, { recursive: true, verbatimSymlinks: true });
  return root;
}
