// `app-gallery-invalid` (rules/gallery/gallery.mts, gallery/gallery.mts): the gallery is optional. No scaffold writes one and no finding asks for one. An app that keeps the site
// fe/gallery/ has its package.json managed, and the dev stack starts it next to web and api.
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { bundledPresets, renderRepo } from '../../../../managed/index.mjs';
import { writeTargets } from '../../../../scaffold/write-targets.mjs';
import { managedFileFindings, type ManagedFinding } from '../../../../managed/managed.mjs';
import { scaffoldBasePort, scaffoldApp } from '../../../../scaffold/app.mjs';
import type { LockResult } from '../../../../scaffold/app.mjs';
import { init } from '../../api/git/init.mjs';
import { loadSlotManifest } from '../slot/slots.mjs';
import { galleryParams, galleryPort, declaredGalleryHosts } from './gallery.mjs';
import { appGalleryFindings } from '../rules/gallery/gallery.mjs';
import { CONTENT_CODES, FINDERS } from '../rules/content-findings.mjs';
import { loadLocalConfig, withGallery } from '../../../../stack/local-config.mjs';
import { normalizeLocal } from '../stack/stack-local-config.mjs';
import { parseYaml } from '../../../engine/yaml.mjs';
import { checkRepo } from '../check/check.mjs';
import { specPins } from '../../../../test/helpers/spec-pins.mjs';
import { sampleApp } from '../../../../test/helpers/sample-app.mjs';
import { addGallerySite } from '../../../../test/helpers/gallery-site.mjs';

const HARNESS = { version: '1.1.0-alpha.3' };
const PARAMS = galleryParams();
const lockedOk = (root: string): LockResult => {
  fs.writeFileSync(path.join(root, 'package-lock.json'), '{}\n');
  return { ok: true };
};

/** A fresh starter of this test's own; its app root. */
const starter = (t: TestContext): string => sampleApp(t);
const at = (root: string, ...parts: string[]): string => path.join(root, ...parts);
const read = (root: string, file: string): string => fs.readFileSync(at(root, ...file.split('/')), 'utf8');
const findings = (root: string) => appGalleryFindings({ repoRoot: root, repo: { kind: 'app' } as never, isRoot: true });

/** A starter that asked for the site. */
async function withSite(t: TestContext): Promise<string> {
  const root = starter(t);
  await addGallerySite(root);
  return root;
}

/** What the check says of the managed files. */
const drift = (root: string): Promise<ManagedFinding[]> => managedFileFindings(root, { presets: bundledPresets(), pins: specPins() });
/** The managed files as their templates say, written by the spec in the place of the agent. */
const apply = async (root: string): Promise<void> => { writeTargets(root, (await renderRepo(root, { presets: bundledPresets(), pins: specPins() })).targets); };

test('the manifest carries the gallery values once: the site, the dev script, the +50 offset, a pinned vite, and the slot that owns the managed file', () => {
  assert.deepEqual({ ...PARAMS }, { site: 'fe/gallery', devScript: 'dev', portOffset: 50, vite: '6.3.5' });
  assert.match(PARAMS.vite, /^\d+\.\d+\.\d+$/u);
  const slot = loadSlotManifest().slots.find((one) => one.id === 'fe.gallery');
  assert.equal(slot?.managedBy, 'gallery');
  assert.equal(slot?.presence, 'optional', 'no app has to keep a gallery');
  assert.equal(galleryPort(3100, PARAMS), 3150);
  assert.equal(galleryPort(3000, PARAMS), 3050);
  assert.equal(galleryPort(null, PARAMS), null);
});

test('the rule is wired: its codes ship with the check and its finder runs', () => {
  for (const code of ['HFS_APP_GALLERY_SHAPE_INVALID']) assert.ok(CONTENT_CODES.includes(code), code);
  assert.ok(FINDERS.includes(appGalleryFindings));
});

test('a scaffold writes no gallery and the gate is green; the site is written when an app asks for it, on base + 50', async (t) => {
  const bare = starter(t);
  assert.equal(fs.existsSync(at(bare, 'fe', 'gallery')), false);
  assert.equal(fs.existsSync(at(bare, 'gallery')), false);
  assert.deepEqual(findings(bare), []);
  assert.deepEqual(await drift(bare), [], 'the starter equals its templates, and none of them is a gallery');
  const root = await withSite(t);
  const base = scaffoldBasePort('demo');
  const pkg = JSON.parse(read(root, 'fe/gallery/package.json'));
  assert.equal(pkg.name, 'demo-gallery');
  assert.deepEqual(pkg.scripts, { dev: `starci test gallery dev --port ${base + 50}`, live: `starci test gallery live --port ${base + 50}`, build: 'starci test gallery build' });
  assert.equal(pkg.devDependencies['@starci/gallery'], (specPins()['@starci/gallery'] as { version: string }).version);
  assert.deepEqual(findings(root), []);
  assert.deepEqual(await drift(root), []);
});

test('no site or half a site is no finding of the gallery, with or without a base port', async (t) => {
  const half = await withSite(t);
  fs.rmSync(at(half, 'fe', 'gallery', 'gallery.config.ts'));
  assert.deepEqual(findings(half), []);
  fs.rmSync(at(half, 'fe', 'gallery'), { recursive: true });
  const stack = at(half, '.starcistacks', 'application-stacks.yaml');
  fs.writeFileSync(stack, read(half, '.starcistacks/application-stacks.yaml').replace(/^\s+basePort: \d+\n/mu, ''));
  assert.deepEqual(findings(half), []);
});

test('only an app root is judged', (t) => {
  const root = starter(t);
  const record = at(root, 'fe', 'apps', 'web', 'src', 'components', 'blocks', 'Broken');
  fs.mkdirSync(record, { recursive: true });
  fs.writeFileSync(path.join(record, 'shape.yaml'), 'title: x\n');
  assert.equal(findings(root).length, 1);
  assert.deepEqual(appGalleryFindings({ repoRoot: root, repo: { kind: 'app' } as never, isRoot: false }), []);
  assert.deepEqual(appGalleryFindings({ repoRoot: root, repo: { kind: 'be' } as never, isRoot: true }), []);
});

test('the check shows an app with a site the whole text of its managed file when it lacks it, and the lines of a hand edit', async (t) => {
  const root = await withSite(t);
  const before = read(root, 'fe/gallery/package.json');
  fs.rmSync(at(root, 'fe', 'gallery', 'package.json'));
  const missing = await drift(root);
  assert.ok(missing.some((finding) => finding.path === 'fe/gallery/package.json' && /is missing; create it with the text below$/u.test(finding.message)));
  // An agent writes what it was shown; nothing else is needed.
  for (const finding of missing) { fs.mkdirSync(path.dirname(at(root, finding.path)), { recursive: true }); fs.writeFileSync(at(root, finding.path), finding['difference'] as string); }
  assert.equal(read(root, 'fe/gallery/package.json'), before);
  assert.deepEqual(await drift(root), []);
  fs.writeFileSync(at(root, 'fe', 'gallery', 'package.json'), before.replace('starci test gallery live', 'starci test gallery dev'));
  const [edited, ...rest] = await drift(root);
  assert.deepEqual(rest, []);
  assert.match(edited?.['difference'] as string, /^--- a\/fe\/gallery\/package\.json\n[\s\S]*^-.*starci test gallery dev[\s\S]*^\+.*starci test gallery live/mu);
  fs.writeFileSync(at(root, 'fe', 'gallery', 'package.json'), before);
  assert.deepEqual(findings(root), [], 'the records stand beside their components: the files of the site give and take none');
});

test('the dev stack starts the gallery on base + 50 next to web and api, with its install, a readiness row and an origin', async (t) => {
  const root = await withSite(t);
  const base = scaffoldBasePort('demo');
  const local = loadLocalConfig({ repoRoot: root, env: 'dev/app' });
  const gallery = local.processes.find((run) => run.name === 'gallery');
  assert.deepEqual(local.processes.map((run) => run.name), ['api', 'web', 'gallery']);
  assert.equal(local.ports['gallery'], base + 50);
  assert.deepEqual({ argv: gallery?.argv, cwd: gallery?.cwd, port: gallery?.port }, { argv: ['npm', 'run', 'dev'], cwd: 'fe/gallery', port: 'gallery' });
  assert.equal(gallery?.health?.url, 'http://127.0.0.1:${port.gallery}/');
  const install = local.setup.find((run) => run.name === 'gallery-install');
  assert.deepEqual({ argv: install?.argv, cwd: install?.cwd, skip: install?.skipIfExists, heavy: install?.heavy }, { argv: ['npm', 'install', '--no-audit', '--no-fund'], cwd: 'fe/gallery', skip: 'node_modules', heavy: 'install' });
  assert.ok(local.ready.some((row) => row.name === 'gallery-live' && row.url === 'http://127.0.0.1:${port.gallery}/'));
  assert.ok(local.origins.some((origin) => origin.name === 'gallery'));
  assert.equal(local.ports['web'], base);
  assert.equal(local.ports['api'], base + 1);
});

const STACK_FILE = '.starcistacks/application-stacks.yaml';
/** Declares the gallery route (and an api route beside it) on the dev tunnel of a starter, right after its `basePort:` line. */
const declareGalleryHost = (root: string, host: string): void => {
  const file = at(root, ...STACK_FILE.split('/'));
  const text = fs.readFileSync(file, 'utf8');
  const lines = text.split(/\r?\n/u);
  const index = lines.findIndex((line) => /^\s+basePort:/u.test(line));
  const pad = /^\s*/u.exec(lines[index] as string)![0];
  lines.splice(index + 1, 0, `${pad}tunnel:`, `${pad}  name: demo-dev`, `${pad}  routes:`, `${pad}    - {name: gallery, host: ${host}, port: gallery}`);
  fs.writeFileSync(file, lines.join('\n'));
};

test('the declared gallery hosts are the hosts of the routes named gallery, sorted; none is []', () => {
  const doc = parseYaml('environments:\n  dev/app:\n    runtime: docker-compose\n    local:\n      basePort: 3100\n      tunnel:\n        name: t\n        routes:\n          - {name: web, host: web.example.org, port: web}\n          - {name: gallery, host: b-gallery.example.org, port: gallery}\n  prod/app:\n    runtime: swarm\n');
  assert.deepEqual(declaredGalleryHosts(doc), ['b-gallery.example.org']);
  assert.deepEqual(declaredGalleryHosts({ environments: { 'dev/app': { runtime: 'docker-compose', local: { basePort: 3100 } } } }), []);
  assert.deepEqual(declaredGalleryHosts(null), []);
});

test('a declared gallery tunnel host reaches `dev` as --allow-host, never `live`, and the stack routes it to the gallery port', async (t) => {
  const root = await withSite(t);
  const scripts = (): Record<string, string> => JSON.parse(read(root, 'fe/gallery/package.json')).scripts as Record<string, string>;
  assert.doesNotMatch(scripts()['dev'] ?? '', /allow-host/u, 'no declared host, no extra host');
  declareGalleryHost(root, 'demo-gallery-dev.example.org');
  assert.match((await drift(root))[0]?.['difference'] as string, /^\+.*--allow-host demo-gallery-dev\.example\.org/mu, 'a declared host the script does not carry is drift');
  await apply(root);
  assert.match(scripts()['dev'] ?? '', / --allow-host demo-gallery-dev\.example\.org$/u);
  assert.doesNotMatch(scripts()['live'] ?? '', /allow-host/u);
  assert.deepEqual(await drift(root), []);
  const local = loadLocalConfig({ repoRoot: root, env: 'dev/app' });
  assert.deepEqual(local.tunnel?.routes, [{ name: 'gallery', host: 'demo-gallery-dev.example.org', port: 'gallery' }]);
  assert.equal(local.ports['gallery'], galleryPort(local.basePort, PARAMS), 'the route reaches the derived gallery port');
  fs.rmSync(at(root, 'fe', 'gallery'), { recursive: true });
  assert.throws(() => loadLocalConfig({ repoRoot: root, env: 'dev/app' }), /STACK_LOCAL_TUNNEL_GALLERY|serves no gallery/u, 'a gallery route with no gallery is refused');
});

test('the gallery route names the gallery port and needs a base port; any other route still names a declared port', () => {
  const base = { basePort: 3100, ports: { db: 54322, web: 3100 }, services: [{ name: 'db', wait: 'healthy' }], processes: [{ name: 'web', argv: ['node', 'x.js'], port: 'web' }] };
  const route = (entry: object, extra: object = {}) => normalizeLocal({ ...base, ...extra, tunnel: { name: 'demo-dev', routes: [entry] } }, { project: 'demo', env: 'dev' });
  assert.ok(route({ name: 'gallery', host: 'g.example.org', port: 'gallery' }).config, 'port gallery without a declared port');
  assert.match(JSON.stringify(route({ name: 'gallery', host: 'g.example.org', port: 'web' }).problems), /gallery route's port is gallery/u);
  assert.match(JSON.stringify(route({ name: 'gallery', host: 'g.example.org', port: 'gallery' }, { basePort: undefined }).problems), /needs local\.basePort/u);
  assert.match(JSON.stringify(route({ name: 'site', host: 's.example.org', port: 'gallery' }).problems), /not a declared port/u);
});

test('the gallery process joins only an app that has a gallery and a base port, and never replaces one the app declares', async (t) => {
  const root = await withSite(t);
  const raw = { basePort: 3100, ports: { db: 54322, web: 3100 }, services: [{ name: 'db', wait: 'healthy' }], processes: [{ name: 'web', argv: ['node', 'x.js'], port: 'web' }] };
  const parsed = normalizeLocal(raw, { project: 'demo', env: 'dev' }).config!;
  assert.deepEqual(withGallery(parsed, root).processes.map((run) => run.name), ['web', 'gallery']);
  assert.equal(withGallery(parsed, root).ports['gallery'], 3150);
  const noBase = normalizeLocal({ ...raw, basePort: undefined }, { project: 'demo', env: 'dev' }).config!;
  assert.equal(withGallery(noBase, root), noBase, 'no base port, no gallery port');
  const own = normalizeLocal({ ...raw, ports: { ...raw.ports, gallery: 3999 }, processes: [...raw.processes, { name: 'gallery', argv: ['node', 'own.js'], port: 'gallery' }] }, { project: 'demo', env: 'dev' }).config!;
  assert.equal(withGallery(own, root), own, 'a declared gallery process is kept');
  const taken = normalizeLocal({ ...raw, ports: { ...raw.ports, other: 3150 } }, { project: 'demo', env: 'dev' }).config!;
  assert.equal(withGallery(taken, root), taken, 'a port already declared by the app is never reused');
  fs.rmSync(at(root, 'fe', 'gallery'), { recursive: true });
  assert.equal(withGallery(parsed, root), parsed, 'no gallery folder, no process');
});

test(`the whole check of a fresh starter finds nothing wrong with the gallery folder: no placement, slot or drift finding, and no doc finding in the whole app`, (t) => {
  const into = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-gallery-check-'));
  t.after(() => fs.rmSync(into, { recursive: true, force: true }));
  const { root, files } = scaffoldApp({ name: 'demo', harness: HARNESS, pins: specPins(HARNESS), into, presets: bundledPresets(), lock: lockedOk, initGit: init });
  assert.deepEqual(files.filter((file) => file.startsWith('fe/gallery/')), [], 'a new app gets no gallery it did not ask for');
  const mine = checkRepo({ repoRoot: root, harness: HARNESS, pins: specPins(HARNESS), files }).findings.filter((finding) => /^(?:fe\/)?gallery(?:\/|$)/u.test(finding.path ?? '') || /GALLERY|HFS_DOC_/u.test(finding.code));
  assert.deepEqual(mine.map((finding) => `${finding.code} ${finding.path}`), []);
});
