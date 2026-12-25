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
 * stand-in for the harness's `starci app check --env prod --push-refs <the hook's stdin>`, which picks the level from the refs: the CLI's deps gate (off when `depsMode` is off, except
 * for a push judged as main at the full level), then the check. It exits with `depsExit`, else `freshExit`. `landInto` is the integration branch of the machine's settings.
 */
export function repository(t: Pick<TestContext, 'after'>, hookText: string, { depsExit = 0, freshExit = 0, depsMode = 'blocking', landInto = 'dev' }: { depsExit?: number; freshExit?: number; depsMode?: 'blocking' | 'off'; landInto?: string } = {}): PrePushRepository {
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
  fs.writeFileSync(path.join(pkg, 'package.json'), JSON.stringify({ type: 'module', exports: { './runtime/scripts/guards/release-push-gate.mjs': './gate.mjs' } }));
  const gate = pathToFileURL(path.resolve(import.meta.dirname, '../../runtime/scripts/guards/release-push-gate.mjs')).href;
  fs.writeFileSync(path.join(pkg, 'gate.mjs'), `export { main } from ${JSON.stringify(gate)};\n`);
  const harness = path.join(root, 'node_modules', 'starci-harness', 'dist');
  fs.mkdirSync(harness, { recursive: true });
  fs.writeFileSync(path.join(harness, 'main.js'), [
    "const args = process.argv.slice(2);",
    "const refs = args[5] ?? '';",
    `const onDevLine = refs.split(/\\r?\\n/).map((line) => line.split(' ')[2]).filter(Boolean).every((name) => name === 'refs/heads/dev' || name.startsWith('refs/heads/lane/') || name === ${JSON.stringify(`refs/heads/${landInto}`)});`,
    "const level = process.env.STARCI_JUDGED_BRANCH !== 'main' && onDevLine ? 'dev' : 'full';",
    "const pushes = (asked) => args.slice(0, 5).join(' ') === 'app check --env prod --push-refs' && args.length === 6 && refs.includes(' refs/') && level === asked;",
    `const deps = (always) => { if ('${depsMode}' === 'off' && !always) console.log('deps: off by declaration (gates of .starcistacks/application-stacks.yaml), not run'); else if (${depsExit} !== 0) { console.error('DEPS_PIN_UNPUBLISHED: stand-in'); process.exit(${depsExit}); } };`,
    `if (pushes('full')) { deps(process.env.STARCI_JUDGED_BRANCH === 'main'); console.log('app check judged branch: ' + (process.env.STARCI_JUDGED_BRANCH || '(the checkout)') + ', push gate: ' + (process.env.STARCI_PUSH_GATE || '(not set)') + ', level full'); if (${freshExit} !== 0) console.error('HFS_CHECK_CACHE_UNWARMED: stand-in'); process.exit(${freshExit}); }`,
    `if (pushes('dev')) { console.log('app check level dev, push refs: ' + refs.split(/\\r?\\n/).join(' | ')); deps(false); process.exit(${freshExit}); }`,
    'process.exit(2);',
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
