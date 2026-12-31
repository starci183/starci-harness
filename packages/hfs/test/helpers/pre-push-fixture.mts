import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { SpawnSyncReturns } from 'node:child_process';
import type { TestContext } from 'node:test';
import { mkdtemp } from './tmpdir.mjs';

export type RefLine = readonly [name: string, sha: string, name2: string, remote: string];
/** `origin` is the folder of the bare remote of that name; it holds `dev` at `head` and no other branch. */
export interface PrePushRepository { root: string; hook: string; head: string; older: string; origin: string }

export const ZERO = '0'.repeat(40);
export const git = (cwd: string, ...args: string[]): string => {
  const run = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t.t', '-c', 'commit.gpgsign=false', '-c', 'tag.gpgsign=false', ...args], { cwd, encoding: 'utf8', windowsHide: true });
  assert.equal(run.status, 0, `git ${args.join(' ')}: ${run.stderr}`);
  return run.stdout.trim();
};

/**
 * Install a package-resolution wrapper so the rendered hook runs the actual bundled gate in a disposable Git repository, beside a
 * stand-in for the harness's `starci app check --env prod --push-refs <the hook's stdin>`: the CLI's deps gate (off when `depsMode` is off, except
 * for a push judged as main), then the one check. It refuses any other argv, and exits with `depsExit`, else `checkExit`.
 */
export function repository(t: Pick<TestContext, 'after'>, hookText: string, { depsExit = 0, checkExit = 0, depsMode = 'blocking' }: { depsExit?: number; checkExit?: number; depsMode?: 'blocking' | 'off' } = {}): PrePushRepository {
  const root = mkdtemp(t, 'hfs-pre-push-');
  git(root, 'init', '-q', '-b', 'main');
  fs.writeFileSync(path.join(root, 'a.txt'), 'first');
  git(root, 'add', 'a.txt');
  git(root, 'commit', '-q', '-m', 'first');
  const older = git(root, 'rev-parse', 'HEAD');
  fs.writeFileSync(path.join(root, 'a.txt'), 'second');
  git(root, 'commit', '-qam', 'second');
  const head = git(root, 'rev-parse', 'HEAD');
  git(root, 'branch', 'dev');
  const origin = mkdtemp(t, 'hfs-pre-push-origin-');
  git(origin, 'init', '-q', '--bare');
  git(root, 'remote', 'add', 'origin', origin);
  // Pushed to the folder, not to the remote's name: the checkout then has no refs/remotes/origin/dev, as one that never fetched.
  git(root, 'push', '-q', origin, 'dev');
  const pkg = path.join(root, 'node_modules', '@starci', 'hfs');
  fs.mkdirSync(pkg, { recursive: true });
  fs.writeFileSync(path.join(pkg, 'package.json'), JSON.stringify({ type: 'module', exports: { './runtime/scripts/guards/release-push-gate.mjs': './gate.mjs', './runtime/scripts/guards/shape-gate.mjs': './shape-gate.mjs' } }));
  const gate = pathToFileURL(path.resolve(import.meta.dirname, '../../runtime/scripts/guards/release-push-gate.mjs')).href;
  fs.writeFileSync(path.join(pkg, 'gate.mjs'), `export { main } from ${JSON.stringify(gate)};\n`);
  const shapes = pathToFileURL(path.resolve(import.meta.dirname, '../../runtime/scripts/guards/shape-gate.mjs')).href;
  fs.writeFileSync(path.join(pkg, 'shape-gate.mjs'), `export { main } from ${JSON.stringify(shapes)};\n`);
  const harness = path.join(root, 'node_modules', 'starci-harness', 'dist');
  fs.mkdirSync(harness, { recursive: true });
  fs.writeFileSync(path.join(harness, 'main.js'), [
    "const args = process.argv.slice(2);",
    "const refs = args[5] ?? '';",
    "const main = process.env.STARCI_JUDGED_BRANCH === 'main';",
    "if (args.slice(0, 5).join(' ') !== 'app check --env prod --push-refs' || args.length !== 6 || !refs.includes(' refs/')) process.exit(2);",
    `if ('${depsMode}' === 'off' && !main) console.log('deps: off by declaration (gates of .starcistacks/application-stacks.yaml), not run'); else if (${depsExit} !== 0) { console.error('DEPS_PIN_UNPUBLISHED: stand-in'); process.exit(${depsExit}); }`,
    "console.log('app check judged branch: ' + (process.env.STARCI_JUDGED_BRANCH || '(the checkout)') + ', refs: ' + refs.split(/\\r?\\n/).join(' | '));",
    `if (${checkExit} !== 0) console.error('app check: red');`,
    `process.exit(${checkExit});`,
    '',
  ].join('\n'));
  const hook = path.join(root, 'pre-push.sh');
  fs.writeFileSync(hook, hookText);
  return { root, hook, head, older, origin };
}

/** Execute the generated shell with Git's ref-list input and a bounded child lifetime. */
export function push({ root, hook }: Pick<PrePushRepository, 'root' | 'hook'>, lines: readonly (readonly string[])[]): SpawnSyncReturns<string> {
  const result = spawnSync('sh', [hook], { cwd: root, input: lines.map(line => line.join(' ')).join('\n') + '\n', encoding: 'utf8', windowsHide: true, timeout: 60000 });
  assert.equal(result.error, undefined, result.error?.message);
  return result;
}

export const ref = (name: string, sha: string, remote: string = ZERO): RefLine => [name, sha, name, remote];
