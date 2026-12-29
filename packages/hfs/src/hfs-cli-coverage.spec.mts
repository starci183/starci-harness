// proves: BE_CLI_REQUIRED
// proves: BE_CLI_REQUIRED
// proves: BE_CLI_CLIENT
// proves: BE_CLI_CLIENT
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { archiveProblems } from '../runtime/scripts/hfs/rules/client-archive.mjs';
import { cliFindings } from '../runtime/scripts/hfs/rules/cli.mjs';
import { declarationShapeProblems } from '../runtime/scripts/hfs/declaration-shape.mjs';
import { createSlotResolver, loadSlotManifest, resolveRepoDeclaration } from '../runtime/scripts/hfs/slots.mjs';
import type { AppRef, ConnectionView } from '../runtime/scripts/hfs/slots.mjs';

const manifest = loadSlotManifest();
const API = { name: 'api', kind: 'api' };
const CLI = { name: 'cli', kind: 'cli' };
const COMMAND = 'be/src/features/cli/migrate/subs/run.cli.ts';
const IMAGE = 'be/apps/cli/Dockerfile';
const CORE = [{ name: 'core', envPrefix: 'CORE_DB', owner: 'api', isolation: 'database' }];

const CLIENT = { name: 'relay-cli', kind: 'client-cli', package: '@acme/relay', bin: 'relay' };
const CLIENT_ROOT = ['be/src/features/client-cli/relay-cli/index.ts', 'be/src/features/client-cli/relay-cli/relay-cli.module.ts'];
const CLIENT_MANIFEST = 'be/apps/relay-cli/package.json';
const CLIENT_BUILD = 'be/apps/relay-cli/tsconfig.build.json';
const CLIENT_FILES = [...CLIENT_ROOT, CLIENT_MANIFEST, CLIENT_BUILD];
const GOOD_MANIFEST = { name: '@acme/relay', version: '0.1.0', bin: { relay: 'dist/apps/relay-cli/src/main.js' }, files: ['dist'], dependencies: { 'nest-commander': '3.21.0' } };
const GOOD_BUILD = { extends: '../../tsconfig.build.json', compilerOptions: { outDir: './dist', rootDir: '../..' }, files: ['src/main.ts'], include: [] };

/** A scratch app root holding the root package.json and the two files of the client cli's package. */
function clientRoot(t: { after: (fn: () => void) => void }, manifestJson: unknown = GOOD_MANIFEST, buildJson: unknown = GOOD_BUILD): string {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-client-cli-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    fs.mkdirSync(path.join(root, 'be/apps/relay-cli'), { recursive: true });
    fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'cli-proof', private: true, dependencies: { 'nest-commander': '3.21.0', typeorm: '0.3.31' } }));
    fs.writeFileSync(path.join(root, CLIENT_MANIFEST), JSON.stringify(manifestJson));
    fs.writeFileSync(path.join(root, CLIENT_BUILD), JSON.stringify(buildJson));
    return root;
}

function input(apps: AppRef[], files: string[], connections: ConnectionView[] = [], kinds: string[] = []) {
    const repo = resolveRepoDeclaration(manifest, {
        hfs: 3,
        kind: 'app',
        project: 'cli-proof',
        sides: {
            be: { apps, connections, ...(kinds.length ? { kinds } : {}) },
            fe: { apps: [{ name: 'web', kind: 'next' }] },
        },
    });
    return { repo, files, resolver: createSlotResolver(manifest, repo) };
}

test(`valid CLI app and image pass for tracked commands`, () => {
      assert.deepEqual(cliFindings(input([API, CLI], [COMMAND, IMAGE])), []);
      assert.deepEqual(cliFindings(input([API], [])), []);
  });

  test(`missing CLI app for tracked commands is invalid`, () => {
      assert.deepEqual(cliFindings(input([API], [COMMAND])).map((finding) => finding.code), ['BE_CLI_REQUIRED']);
  });

  test(`invalid CLI name and missing CLI image are rejected`, () => {
      const renamed = cliFindings(input([API, { name: 'ops', kind: 'cli' }], [COMMAND]));
      assert.deepEqual(renamed.map((finding) => finding.code), ['BE_CLI_REQUIRED']);
      assert.equal(renamed[0]!.app, 'ops');
      const imageless = cliFindings(input([API, CLI], [COMMAND]));
      assert.deepEqual(imageless.map((finding) => finding.code), ['BE_CLI_REQUIRED']);
      assert.equal(imageless[0]!.path, IMAGE);
  });

  test(`connection-only requirements follow the actual slot`, () => {
      const findings = cliFindings(input([API], [], CORE));
      assert.deepEqual(findings.map((finding) => finding.code), []);
  });
  test(`a client cli beside the ops cli passes with its package, its build config and its own feature root`, (t) => {
      const repoRoot = clientRoot(t);
      assert.deepEqual(cliFindings({ ...input([API, CLI, CLIENT], [COMMAND, IMAGE, ...CLIENT_FILES], [], ['api', 'cli', 'client-cli']), repoRoot }), []);
      const resolver = input([API, CLI, CLIENT], []).resolver.sides!.be;
      assert.equal(resolver.classifyPath('apps/relay-cli/src/main.ts').slot, 'be.app.client-cli');
      assert.equal(resolver.classifyPath('apps/relay-cli/package.json').slot, 'be.app.client-cli.package');
      assert.equal(resolver.classifyPath('src/features/client-cli/relay-cli/run/subs/task.cli.ts').slot, 'be.client-cli');
      assert.notEqual(resolver.classifyPath('apps/relay-cli/Dockerfile').status, 'owned', 'a client cli has no image');
      assert.notEqual(resolver.classifyPath('apps/cli/package.json').status, 'owned', 'only a client cli has a manifest of its own');
      assert.equal(resolver.classifyPath('apps/cli/Dockerfile').slot, 'repo.app-image');
  });

  test(`a second app of kind cli stays refused, and a client cli never stands in for the ops cli`, () => {
      const second = cliFindings(input([API, CLI, { name: 'relay-cli', kind: 'cli' }], [COMMAND, IMAGE]));
      assert.deepEqual(second.map((finding) => finding.code), ['BE_CLI_REQUIRED']);
      assert.match(second[0]!.message, /client-cli/);
      const alone = cliFindings(input([API, CLIENT], [COMMAND, ...CLIENT_FILES]));
      assert.ok(alone.some((finding) => finding.code === 'BE_CLI_REQUIRED' && finding.path === 'hfs.json'), 'an ops command still needs the ops cli');
  });

  test(`a client cli without package or bin, without its root or its package files is invalid`, () => {
      const bare = cliFindings(input([API, CLI, { name: 'relay-cli', kind: 'client-cli' }], [COMMAND, IMAGE, ...CLIENT_FILES]));
      assert.deepEqual(bare.map((finding) => [finding.code, finding.field]), [['BE_CLI_CLIENT', 'package'], ['BE_CLI_CLIENT', 'bin']]);
      const onOps = cliFindings(input([API, { ...CLI, bin: 'ops' }], [COMMAND, IMAGE]));
      assert.deepEqual(onOps.map((finding) => [finding.code, finding.app]), [['BE_CLI_CLIENT', 'cli']]);
      const twin = cliFindings(input([API, CLI, CLIENT, { ...CLIENT, name: 'other-cli' }], [COMMAND, IMAGE, ...CLIENT_FILES, ...CLIENT_FILES.map((file) => file.replaceAll('relay-cli', 'other-cli'))]));
      assert.deepEqual(twin.map((finding) => finding.field), ['package', 'bin']);
      const rootless = cliFindings(input([API, CLI, CLIENT], [COMMAND, IMAGE, CLIENT_MANIFEST, CLIENT_BUILD]));
      assert.deepEqual(rootless.map((finding) => finding.path), ['be/src/features/client-cli/relay-cli/']);
      const stray = cliFindings(input([API, CLI, CLIENT], [COMMAND, IMAGE, ...CLIENT_FILES, 'be/src/features/client-cli/ghost/index.ts']));
      assert.deepEqual(stray.map((finding) => finding.path), ['be/src/features/client-cli/ghost/']);
      const unpackaged = cliFindings(input([API, CLI, CLIENT], [COMMAND, IMAGE, ...CLIENT_ROOT]));
      assert.deepEqual(unpackaged.map((finding) => finding.path), [CLIENT_MANIFEST, CLIENT_BUILD]);
      assert.ok(unpackaged.every((finding) => finding.code === 'BE_CLI_CLIENT'));
  });

  test(`a client cli package that differs from its declaration or the root pins is invalid`, (t) => {
      const files = [COMMAND, IMAGE, ...CLIENT_FILES];
      const judge = (manifestJson: unknown, buildJson: unknown = GOOD_BUILD) => cliFindings({ ...input([API, CLI, CLIENT], files), repoRoot: clientRoot(t, manifestJson, buildJson) });
      const wrong = judge({ name: '@acme/other', private: true, bin: { relay: 'be/dist/apps/relay-cli/src/main.js' }, files: ['src'], dependencies: { 'nest-commander': '3.20.0', lodash: '4.17.21' } });
      assert.ok(wrong.every((finding) => finding.code === 'BE_CLI_CLIENT' && finding.path === CLIENT_MANIFEST));
      const said = wrong.map((finding) => finding.message).join('\n');
      for (const part of [/its name is "@acme\/other"/, /its bin is/, /it is private/, /no semver version/, /files do not hold dist/, /nest-commander@3\.20\.0; the app root pins 3\.21\.0/, /lodash, which the app root's package\.json does not pin/]) assert.match(said, part);
      const whole = judge(GOOD_MANIFEST, { compilerOptions: { outDir: '../../dist', rootDir: '.' }, include: ['src/**/*.ts'] });
      assert.deepEqual(whole.map((finding) => finding.path), [CLIENT_BUILD, CLIENT_BUILD, CLIENT_BUILD, CLIENT_BUILD]);
  });

  test(`a client cli that declares a bundle ships its one bundled file, and only a declared bundle may track bundle.mts`, (t) => {
      const BUNDLED = { ...CLIENT, bundle: true };
      const BUNDLER = 'be/apps/relay-cli/bundle.mts';
      const files = [COMMAND, IMAGE, ...CLIENT_FILES, BUNDLER];
      const bundleManifest = { name: '@acme/relay', version: '0.1.0', bin: { relay: 'dist/bundle/relay.cjs' }, files: ['dist/bundle', 'README.md'],
          scripts: { prepack: 'node bundle.mts' }, devDependencies: { 'nest-commander': '3.21.0', esbuild: '0.28.2' } };
      const judge = (apps: AppRef[], tracked: string[], manifestJson: unknown) => cliFindings({ ...input([API, CLI, ...apps], tracked, [], ['api', 'cli', 'client-cli']), repoRoot: clientRoot(t, manifestJson) });
      assert.deepEqual(judge([BUNDLED], files, bundleManifest), [], 'a declared bundle with its script, bin, files and prepack passes');
      const resolver = input([API, CLI, BUNDLED], []).resolver.sides!.be;
      assert.equal(resolver.classifyPath('apps/relay-cli/bundle.mts').slot, 'be.app.client-cli.package');

      const wrong = judge([BUNDLED], files, { ...bundleManifest, bin: { relay: 'dist/apps/relay-cli/src/main.js' }, files: ['dist/apps'], scripts: {}, dependencies: { 'nest-commander': '3.21.0' } });
      assert.ok(wrong.every((finding) => finding.code === 'BE_CLI_CLIENT' && finding.path === CLIENT_MANIFEST));
      const said = wrong.map((finding) => finding.message).join('\n');
      for (const part of [/bin is \{ "relay": "dist\/bundle\/relay\.cjs" \}/, /files do not hold dist\/bundle/, /prepack is "node bundle\.mts"/, /lists the runtime dependencies nest-commander/]) assert.match(said, part);

      const scriptless = judge([BUNDLED], [COMMAND, IMAGE, ...CLIENT_FILES], bundleManifest);
      assert.deepEqual(scriptless.map((finding) => finding.path), [BUNDLER], 'a declared bundle tracks its script');
      const undeclared = judge([CLIENT], files, GOOD_MANIFEST);
      assert.deepEqual(undeclared.map((finding) => finding.path), [BUNDLER], 'bundle.mts without a declared bundle is refused');
      const shape = (app: Record<string, unknown>): string => declarationShapeProblems({ hfs: 3, kind: 'app', project: 'cli-proof',
          sides: { be: { apps: [API, app], kinds: ['api', 'client-cli'] }, fe: { apps: [{ name: 'web', kind: 'next' }], grammar: 'core' } } }, ['be', 'fe']).join('; ');
      assert.doesNotMatch(shape(BUNDLED), /bundle/, 'hfs.json admits bundle: true on a client cli');
      assert.match(shape({ ...CLIENT, bundle: 'esbuild' }), /bundle is declared true by a client cli of be only/);
      assert.match(shape({ name: 'worker', kind: 'api', bundle: true }), /bundle is declared true by a client cli of be only/);
      const unbundled = judge([CLIENT], [COMMAND, IMAGE, ...CLIENT_FILES], bundleManifest);
      assert.ok(unbundled.some((finding) => finding.code === 'BE_CLI_CLIENT' && /its bin is/.test(finding.message)), 'without the declaration a bundled bin stays refused');
  });

const ARCHIVE = { ...CLIENT, archiveServer: 'download' };
const SERVER = { name: 'download', kind: 'server', transports: ['http'] };
const PRIVATE = { ...GOOD_MANIFEST, private: true, scripts: { prepack: 'node ../../../scripts/build-relay-cli.mts' } };
const PACK = 'scripts/pack-relay-cli.mts';
const BUILD = 'scripts/build-relay-cli.mts';
const DOWNLOAD_IMAGE = 'be/apps/download/Dockerfile';
const ARCHIVE_FILES = [...CLIENT_FILES, PACK, BUILD, DOWNLOAD_IMAGE];
const IMAGE_LINES = [
  'FROM node AS build',
  'COPY be/apps/relay-cli be/apps/relay-cli',
  'COPY scripts/build-relay-cli.mts scripts/pack-relay-cli.mts scripts/',
  'RUN node scripts/pack-relay-cli.mts',
  'FROM node AS runtime',
  'COPY --from=build /app/be/relay-cli-download be/relay-cli-download',
];

test('only a client CLI may name a server for its archive', () => {
  const shape = (app: Record<string, unknown>) => declarationShapeProblems({ hfs: 3, kind: 'app', project: 'cli-proof',
    sides: { be: { apps: [API, SERVER, app], kinds: ['api', 'client-cli'] }, fe: { apps: [{ name: 'web', kind: 'next' }], grammar: 'core' } } }, ['be', 'fe']).join('; ');
  assert.doesNotMatch(shape(ARCHIVE), /archiveServer|must be \{name, kind\}/u);
  for (const archiveServer of [true, null, '../other', '']) assert.match(shape({ ...CLIENT, archiveServer }), /archiveServer/u);
  assert.match(shape({ ...CLI, archiveServer: SERVER.name }), /archiveServer/u);
  assert.match(shape({ ...ARCHIVE, bundle: true }), /archiveServer/u);
  for (const invalid of [{ name: '../x' }, { bin: 'a/b' }, { package: '@x/mal"icious' }, { archiveServer: '../server' }]) {
    assert.equal(archiveProblems({ ...ARCHIVE, ...invalid }, [SERVER], new Set(), undefined)[0]?.path, 'hfs.json');
  }
});

test('a private archive requires the exact verifier, a real HTTP server and its final image', (t) => {
  const repoRoot = clientRoot(t, PRIVATE);
  const put = (file: string, value: string) => {
    fs.mkdirSync(path.dirname(path.join(repoRoot, file)), { recursive: true });
    fs.writeFileSync(path.join(repoRoot, file), value);
  };
  const check = (files = ARCHIVE_FILES, apps: AppRef[] = [SERVER, ARCHIVE]) => cliFindings({ ...input([API, ...apps], files), repoRoot });
  const script = fs.readFileSync(new URL('../templates/app/pack-client.mts', import.meta.url), 'utf8')
    .replaceAll('{{client}}', CLIENT.name).replaceAll('{{bin}}', CLIENT.bin).replaceAll('{{package}}', CLIENT.package);
  put(PACK, script);
  put(BUILD, '// build the private cli');
  put(DOWNLOAD_IMAGE, IMAGE_LINES.join('\n'));
  assert.deepEqual(check(), []);
  for (const missing of [PACK, BUILD, DOWNLOAD_IMAGE]) assert.ok(check(ARCHIVE_FILES.filter(file => file !== missing)).some(f => f.path === missing));
  for (const server of [CLI, { ...SERVER, transports: ['websocket'] }, { ...SERVER, name: 'different' }]) {
    assert.ok(check(ARCHIVE_FILES, [server, ARCHIVE]).some(f => f.code === 'BE_CLI_CLIENT' && f.path === 'hfs.json'));
  }
  for (const line of ['sha256', '--version', 'integrity']) {
    put(PACK, script.replaceAll(line, 'changed'));
    assert.ok(check().some(f => f.path === PACK && f.message.includes('sha256')));
  }
  put(PACK, script);
  for (const bad of [1, 2, 3, 5]) {
    put(DOWNLOAD_IMAGE, IMAGE_LINES.map((line, i) => i === bad ? '# ' + line : line).join('\n'));
    assert.ok(check().some(f => f.path === DOWNLOAD_IMAGE));
  }
  put(DOWNLOAD_IMAGE, IMAGE_LINES.join('\n'));
  for (const invalid of [{ private: false }, { version: 'unstable' }, { scripts: {} }, { dependencies: { 'nest-commander': '3.19.0' } }]) {
    put(CLIENT_MANIFEST, JSON.stringify({ ...PRIVATE, ...invalid }));
    assert.ok(check().some(f => f.path === CLIENT_MANIFEST));
  }
});

test('the image packer checks the archive bytes and the executable version before handing out any download', t => {
  const script = fs.readFileSync(new URL('../templates/app/pack-client.mts', import.meta.url), 'utf8')
    .replaceAll('{{client}}', CLIENT.name).replaceAll('{{bin}}', CLIENT.bin).replaceAll('{{package}}', CLIENT.package);
  for (const scenario of ['missing', 'swapped', 'wrong-version', 'refused', 'valid']) {
    const root = clientRoot(t, PRIVATE);
    fs.mkdirSync(path.join(root, 'scripts'));
    fs.writeFileSync(path.join(root, PACK), script);
    // A stand-in for @starci/execa emulates the npm result and CLI output. No registry, workspace build or app code runs.
    const stand = path.join(root, 'node_modules/@starci/execa');
    fs.mkdirSync(stand, { recursive: true });
    fs.writeFileSync(path.join(stand, 'package.json'), JSON.stringify({ name: '@starci/execa', type: 'module', exports: './index.js' }));
    fs.writeFileSync(path.join(stand, 'index.js'), `
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
const scenario = process.argv.at(-1);
export const runSync = (program, args, options) => {
  if (program !== 'npm') return { exitCode: 0, failed: false, stdout: args.includes('--help') ? 'Usage:' : scenario === 'wrong-version' ? '9.0.0' : '0.1.0', stderr: '' };
  const entry = 'dist/apps/relay-cli/src/main.js';
  const main = path.join(options.cwd, entry);
  fs.mkdirSync(path.dirname(main), { recursive: true });
  fs.writeFileSync(main, 'stub');
  const filename = 'acme-relay-0.1.0.tgz';
  if (fs.existsSync(path.resolve(options.cwd, args.at(-1), 'stale.tgz'))) throw new Error('the download folder was not emptied');
  if (scenario === 'refused') return { exitCode: 1, failed: true, shortMessage: 'Command failed with exit code 1', stdout: 'E404 the registry said no' };
  if (scenario !== 'missing') fs.writeFileSync(path.resolve(options.cwd, args.at(-1), filename), scenario === 'swapped' ? 'second' : 'first');
  const integrity = 'sha512-' + createHash('sha512').update('first').digest('base64');
  const files = ['README.md', entry, 'package.json'].map(path => ({ path }));
  return { exitCode: 0, failed: false, stdout: JSON.stringify([{ filename, name: '@acme/relay', version: '0.1.0', files, integrity }], null, 2) };
};
`);
    fs.mkdirSync(path.join(root, 'be/relay-cli-download'), { recursive: true });
    fs.writeFileSync(path.join(root, 'be/relay-cli-download/stale.tgz'), 'old');
    const run = spawnSync(process.execPath, [PACK, scenario], { cwd: root, encoding: 'utf8', timeout: 15_000 });
    const download = path.join(root, 'be/relay-cli-download/relay');
    if (scenario === 'valid') {
      assert.equal(run.status, 0, run.stderr);
      assert.equal(fs.readFileSync(download + '.tgz', 'utf8'), 'first');
      assert.equal(fs.readFileSync(download + '.version', 'utf8'), '0.1.0\n');
      assert.equal(fs.readFileSync(download + '.tgz.sha256', 'utf8'), createHash('sha256').update('first').digest('hex') + '  relay-0.1.0.tgz\n');
    } else {
      assert.notEqual(run.status, 0);
      assert.match(run.stderr, scenario === 'refused' ? /E404 the registry said no/ : scenario === 'missing' ? /ENOENT/ : scenario === 'swapped' ? /differs from npm pack/ : /version differs/);
      for (const suffix of ['.tgz', '.version', '.tgz.sha256']) assert.equal(fs.existsSync(download + suffix), false);
    }
  }
});
