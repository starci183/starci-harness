// artifact-key.spec.mts - the content key of a built artifact (cache/artifact-key.mts, cache/image-inputs.mts) and the verb that prints it (ci/artifact.mts `starci app artifact key`):
// the key moves with what the build reads and with nothing else, a Dockerfile it cannot judge is refused, and the same content gives the same key on every host.
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { artifactKey, blobIds } from '../cache/artifact-key.mjs';
import { expand, globToRegExp, ignoreRules, imageInputs, isIgnored, parseDockerfile, words } from '../cache/image-inputs.mjs';
import { artifactMain } from '../ci/artifact.mjs';
import { mkdtemp } from './helpers/tmpdir.mjs';

const BASE = 'node:22.20.0-alpine3.22@sha256:dbcedd8aeab47fbc0f4dd4bffa55b7c3c729a707875968d467aaaea42d6225af';
const DOCKERFILE = `FROM ${BASE} AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY src src
COPY docs/*.md docs/
FROM ${BASE}
COPY --from=build /app/dist /app
`;

const git = (root: string, ...args: string[]): string => {
  const run = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.org', '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', ...args], { cwd: root, encoding: 'utf8' });
  assert.equal(run.status, 0, `git ${args.join(' ')}: ${run.stderr}`);
  return run.stdout;
};

/** A repository holding one image's sources; `files` are written and committed. */
function repo(t: TestContext, files: Record<string, string>): string {
  const root = mkdtemp(t, 'starci-artifact-key-');
  git(root, 'init', '-q');
  write(root, files);
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'init');
  return root;
}
const write = (root: string, files: Record<string, string>): void => {
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  }
};
const SOURCES = { Dockerfile: DOCKERFILE, 'package.json': '{}\n', 'package-lock.json': '{}\n', 'src/a.ts': 'a\n', 'docs/one.md': '1\n', 'docs/skip.txt': 's\n', 'other/b.ts': 'b\n', '.dockerignore': 'src/secret\n' };

/** The key `artifactMain` prints for the image of `Dockerfile` in `root`. */
async function keyOf(root: string, extra: string[] = []): Promise<{ code: number; out: string; err: string }> {
  let out = '';
  let err = '';
  const code = await artifactMain(['key', '--kind', 'image', '--name', 'app', '--file', 'Dockerfile', ...extra], { cwd: root, stdout: (text) => { out += text; }, stderr: (text) => { err += text; } });
  return { code, out: out.trim(), err: err.trim() };
}

test('artifactKey is a pure, order-independent digest that moves with the kind, the name, any file id and any part', () => {
  const files = { 'a.txt': 'a'.repeat(40), 'b.txt': 'b'.repeat(40) };
  const base = artifactKey({ kind: 'image', name: 'api', files, parts: { platforms: 'linux/amd64' } });
  assert.match(base, /^[0-9a-f]{64}$/u);
  assert.equal(artifactKey({ kind: 'image', name: 'api', files: { 'b.txt': files['b.txt'], 'a.txt': files['a.txt'] }, parts: { platforms: 'linux/amd64' } }), base, 'the order of the files is no input');
  for (const other of [
    artifactKey({ kind: 'chart', name: 'api', files, parts: { platforms: 'linux/amd64' } }),
    artifactKey({ kind: 'image', name: 'web', files, parts: { platforms: 'linux/amd64' } }),
    artifactKey({ kind: 'image', name: 'api', files: { ...files, 'a.txt': 'c'.repeat(40) }, parts: { platforms: 'linux/amd64' } }),
    artifactKey({ kind: 'image', name: 'api', files: { ...files, 'c.txt': 'c'.repeat(40) }, parts: { platforms: 'linux/amd64' } }),
    artifactKey({ kind: 'image', name: 'api', files, parts: { platforms: 'linux/amd64,linux/arm64' } }),
    artifactKey({ kind: 'image', name: 'api', files }),
  ]) assert.notEqual(other, base);
  assert.notEqual(artifactKey({ kind: 'image', name: 'api', files: { a: 'x'.repeat(40) } }), artifactKey({ kind: 'image', name: 'api', files: {}, parts: { a: 'x'.repeat(40) } }), 'a file and a part of one name are not one input');
});

test('the Dockerfile reader: continuations, comments, heredocs, JSON and quoted words, ARG expansion', () => {
  const parsed = parseDockerfile('# syntax=docker/dockerfile:1.7\r\nFROM a AS x\r\n# note\r\nRUN a \\\r\n  # inner comment\r\n  && b\r\nCOPY <<EOF /etc/app.conf\r\nCOPY not-an-instruction\r\nEOF\r\nCOPY ["a b", "c"] ./\r\n');
  assert.equal(parsed.syntax, 'docker/dockerfile:1.7');
  assert.deepEqual(parsed.instructions.map((entry) => entry.name), ['FROM', 'RUN', 'COPY', 'COPY']);
  assert.equal(parsed.instructions[1]?.text.replace(/\s+/gu, ' '), 'a && b');
  assert.deepEqual(words('["a b", "c"] ./'.split(' ./')[0] as string), ['a b', 'c']);
  assert.deepEqual(words('--chown=1:1 "my dir/a" b ./'), ['--chown=1:1', 'my dir/a', 'b', './']);
  const vars = new Map([['A', 'x'], ['EMPTY', '']]);
  assert.equal(expand('$A/${A}/${B:-d}/${EMPTY:-e}/${EMPTY-f}/${A:+yes}/${B:+no}', vars), 'x/x/d/e//yes/');
});

test('.dockerignore: the last matching rule decides, a folder rule covers what is below, ! re-includes', () => {
  const rules = ignoreRules('# c\n**/node_modules\n/dist\n*.log\nbuild\n!build/keep.txt\n');
  for (const [file, ignored] of [['a/node_modules/x/y.js', true], ['dist/a.js', true], ['src/dist/a.js', false], ['a.log', true], ['src/a.log', false], ['build/x', true], ['build/keep.txt', false], ['src/a.ts', false]] as const) assert.equal(isIgnored(rules, file), ignored, file);
  assert.ok(globToRegExp('docs/*.md').test('docs/one.md') && !globToRegExp('docs/*.md').test('docs/a/one.md'));
  assert.ok(globToRegExp('**/*.ts').test('a/b/c.ts') && globToRegExp('**/*.ts').test('c.ts'));
});

test('the key follows what COPY reads and nothing else: an unread file, an ignored file and a file outside the copied glob never move it', async (t) => {
  const root = repo(t, SOURCES);
  const first = await keyOf(root);
  assert.equal(first.code, 0, first.err);
  assert.match(first.out, /^[0-9a-f]{64}$/u, 'stdout is the key alone');
  const inputs = imageInputs({ root, dockerfile: 'Dockerfile', ids: blobIds(root) });
  assert.deepEqual(Object.keys(inputs.files).sort(), ['.dockerignore', 'Dockerfile', 'docs/one.md', 'package-lock.json', 'package.json', 'src/a.ts'], 'the glob docs/*.md reads one.md and not skip.txt; other/ is never read');
  assert.deepEqual(inputs.bases, [BASE]);
  write(root, { 'other/b.ts': 'changed\n', 'docs/skip.txt': 'changed\n', 'src/secret': 'x\n' });
  assert.equal((await keyOf(root)).out, first.out, 'files the Dockerfile does not read, and an ignored one, are no input (even uncommitted)');
  for (const file of ['src/a.ts', 'docs/one.md', 'package-lock.json']) {
    write(root, { [file]: 'edited\n' });
    assert.notEqual((await keyOf(root)).out, first.out, `${file} is read by the build`);
    git(root, 'checkout', '-q', '--', file);
  }
  assert.equal((await keyOf(root)).out, first.out, 'a file put back is the same key');
  write(root, { Dockerfile: `${DOCKERFILE}ENV A=1\n` });
  assert.notEqual((await keyOf(root)).out, first.out, 'the Dockerfile is an input');
});

test('the key names the build values, the platforms and the builder; the same content in a clone of another line ending is one key', async (t) => {
  const root = repo(t, SOURCES);
  fs.writeFileSync(path.join(root, 'args-a'), 'A=1\nB=2\n');
  fs.writeFileSync(path.join(root, 'args-b'), 'B=2\r\nA=1\r\n');
  fs.writeFileSync(path.join(root, 'args-c'), 'A=1\nB=3\n');
  const a = (await keyOf(root, ['--build-args-file', 'args-a'])).out;
  assert.equal((await keyOf(root, ['--build-args-file', 'args-b'])).out, a, 'the order and the newline of the values are no input');
  assert.notEqual((await keyOf(root, ['--build-args-file', 'args-c'])).out, a);
  assert.notEqual((await keyOf(root)).out, a, 'no values and some values are two images');
  assert.notEqual((await keyOf(root, ['--build-args-file', 'args-a', '--part', 'platforms=linux/arm64'])).out, a);
  assert.notEqual((await keyOf(root, ['--build-args-file', 'args-a', '--part', 'builder=remote'])).out, a);
  // A clone of the same commit on a host that writes CRLF holds the same blob ids: git's own ids, not the bytes on disk.
  const clone = mkdtemp(t, 'starci-artifact-key-clone-');
  git(clone, 'init', '-q');
  git(clone, 'config', 'core.autocrlf', 'true');
  for (const [file, text] of Object.entries(SOURCES)) write(clone, { [file]: text.replaceAll('\n', '\r\n') });
  git(clone, 'add', '-A');
  assert.deepEqual([...blobIds(clone)].sort(), [...blobIds(root)].filter(([file]) => Object.hasOwn(SOURCES, file)).sort(), 'CRLF in the work tree and LF in the commit are one blob id per file');
});

test('a Dockerfile the reader cannot judge is refused with a code: an unpinned base, a remote ADD, a source outside the context', async (t) => {
  const unpinned = repo(t, { ...SOURCES, Dockerfile: DOCKERFILE.replace(`FROM ${BASE}\n`, 'FROM node:22-alpine\n') });
  const refusedBase = await keyOf(unpinned);
  assert.equal(refusedBase.code, 1);
  assert.match(refusedBase.err, /^ARTIFACT_KEY_BASE_UNPINNED: Dockerfile line 7: the base image node:22-alpine is not pinned by digest/u);
  assert.equal(refusedBase.out, '', 'no key is printed for an image whose base moves');
  const remote = repo(t, { ...SOURCES, Dockerfile: `${DOCKERFILE}ADD https://example.org/x.tar /x\n` });
  assert.match((await keyOf(remote)).err, /^ARTIFACT_KEY_REMOTE_ADD/u);
  const escape = repo(t, { ...SOURCES, Dockerfile: `${DOCKERFILE}COPY ../x /x\n` });
  assert.match((await keyOf(escape)).err, /^ARTIFACT_KEY_CONTEXT_ESCAPE/u);
  // A base named by an ARG is resolved the way the build resolves it, and an earlier stage is no base image.
  const arg = repo(t, { ...SOURCES, Dockerfile: `ARG NODE=${BASE}\nFROM \${NODE} AS one\nFROM one\nFROM scratch\n` });
  assert.equal((await keyOf(arg)).code, 0);
});

test('a bind mount of a RUN, a COPY --exclude and a --from copy: the mount reads the context, --from does not', (t) => {
  const root = repo(t, { ...SOURCES, Dockerfile: `FROM ${BASE}\nRUN --mount=type=bind,source=other,target=/o ls /o\nRUN --mount=type=bind,from=x,source=/q,target=/q true\nCOPY --exclude=docs/*.md docs docs\n` });
  const { files } = imageInputs({ root, dockerfile: 'Dockerfile', ids: blobIds(root) });
  assert.deepEqual(Object.keys(files).sort(), ['.dockerignore', 'Dockerfile', 'docs/skip.txt', 'other/b.ts', 'package-lock.json']);
});

test('the chart kind keys the files of its folder, and the verb refuses what it does not know', async (t) => {
  const root = repo(t, { 'charts/app/Chart.yaml': 'name: app\n', 'charts/app/Chart.lock': 'x\n', 'charts/app/templates/a.yaml': 'a\n', 'charts/other/Chart.yaml': 'name: other\n' });
  const run = async (...argv: string[]): Promise<{ code: number; out: string; err: string }> => {
    let out = '';
    let err = '';
    const code = await artifactMain(argv, { cwd: root, stdout: (text) => { out += text; }, stderr: (text) => { err += text; } });
    return { code, out: out.trim(), err: err.trim() };
  };
  const key = await run('key', '--kind', 'chart', '--name', 'app', '--path', 'charts/app');
  assert.match(key.out, /^[0-9a-f]{64}$/u);
  write(root, { 'charts/other/Chart.yaml': 'name: changed\n' });
  assert.equal((await run('key', '--kind', 'chart', '--name', 'app', '--path', 'charts/app')).out, key.out, 'a sibling chart is no input');
  assert.notEqual((await run('key', '--kind', 'chart', '--name', 'app', '--path', 'charts/app', '--part', 'images=sha256:aa')).out, key.out, 'the image digests a release names are a part');
  const json = JSON.parse((await run('key', '--kind', 'chart', '--name', 'app', '--path', 'charts/app', '--json')).out) as { files: number; key: string };
  assert.equal(json.files, 3);
  assert.equal(json.key, key.out);
  for (const argv of [['key'], ['key', '--kind', 'image', '--name', 'app'], ['key', '--kind', 'chart', '--name', 'App', '--path', 'x'], ['key', '--kind', 'image', '--name', 'a', '--file', 'F', '--path', 'x'], ['key', '--kind', 'chart', '--name', 'a', '--path', 'x', '--bogus', '1'], ['key', '--kind', 'chart', '--name', 'a', '--path', 'x', '--part', 'Bad'], ['list']]) {
    assert.equal((await run(...argv)).code, 2, argv.join(' '));
  }
  assert.equal((await run('key', '--kind', 'chart', '--name', 'app', '--path', 'charts/nothing')).code, 1);
});
