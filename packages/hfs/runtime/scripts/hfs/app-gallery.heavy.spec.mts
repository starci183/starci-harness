// `app-gallery-missing` (rules/gallery.mts, scripts/hfs/gallery.mts, scripts/hfs/gallery-explain.mts): every app source repository carries the screenshot gallery - a managed Vite app
// at gallery/ that serves on local.basePort + 50, - and every page of it (gallery/pages/<area>/<page>/) carries a screen.yaml or explain.md
// that says why each region is drawn that way. A scaffold writes it, `starci app check` shows an existing app its files, the dev stack starts it next to web and api, and the
// gate names each way it can be missing and each page that is not explained.
import { after, test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { bundledPresets, renderRepo } from '../../../managed/index.mjs';
import { writeTargets } from '../../../scaffold/write-targets.mjs';
import { managedFileFindings, type ManagedFinding } from '../../../managed/managed.mjs';
import { scaffoldBasePort, scaffoldApp } from '../../../scaffold/app.mjs';
import type { LockResult } from '../../../scaffold/app.mjs';
import { init } from '../api/git/init.mjs';
import { loadSlotManifest } from './slots.mjs';
import { galleryParams, galleryPort, declaredBasePort, galleryLocale, galleryTexts, declaredDefaultLocale, GALLERY_LABELS, declaredGalleryHosts, galleryAllowedHosts } from './gallery.mjs';
import { appGalleryFindings, galleryScreens, GALLERY_FILES, SITE_FILES } from './rules/gallery.mjs';
import { hasOptionsSection, parseExplain, missingFrontMatter, linkTargets, flowList, SHOT_FILES } from './gallery-explain.mjs';
import { A15_CODES, FINDERS } from './rules/a15-findings.mjs';
import { loadLocalConfig, withGallery } from '../../../stack/local-config.mjs';
import { normalizeLocal } from './stack-local-config.mjs';
import { parseYaml } from '../../engine/yaml.mjs';
import { checkRepo } from './check.mjs';
import { specPins } from '../../../test/helpers/spec-pins.mjs';
import { sampleApp } from '../../../test/helpers/sample-app.mjs';
import { mkdtemp } from '../../../test/helpers/tmpdir.mjs';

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
const findings = (root: string, all: string[] = []) => appGalleryFindings({ repoRoot: root, repo: { kind: 'app' } as never, isRoot: true, all });

/** What removes the folders of the one screen app this file builds, run when the file ends. */
const shared: (() => unknown)[] = [];
after(async () => { for (const remove of shared) await remove(); });

let screenBuilt: Promise<string> | undefined;
async function buildScreenApp(): Promise<string> {
  const root = sampleApp({ after: (remove) => { shared.push(remove as () => unknown); } });
  fs.mkdirSync(at(root, 'gallery', 'pages', 'home', 'start'), { recursive: true });
  fs.writeFileSync(at(root, 'gallery', 'pages', 'home', 'start', 'explain.md'), '---\ntitle: Start\nroute: /\narea: home\n---\n## Header\nVì sao: because\nGrammar: `Page`\n');
  await apply(root);
  return root;
}

/**
 * An app that still keeps a screen: the starter with one explained screen and the managed files of its root gallery, as the check shows them.
 * Built once for the file, and every test gets a copy of its own; a build that failed fails each test that asks.
 */
async function screenApp(t: TestContext): Promise<string> {
  const template = await (screenBuilt ??= buildScreenApp());
  const into = mkdtemp(t, 'hfs-gallery-');
  const root = path.join(into, path.basename(template));
  fs.cpSync(template, root, { recursive: true });
  return root;
}

/** What the check says of the managed files. */
const drift = (root: string): Promise<ManagedFinding[]> => managedFileFindings(root, { presets: bundledPresets(), pins: specPins() });
/** The managed files as their templates say, written by the spec in the place of the agent. */
const apply = async (root: string): Promise<void> => { writeTargets(root, (await renderRepo(root, { presets: bundledPresets(), pins: specPins() })).targets); };

test('the manifest carries the gallery values once: the folder, the dev script, the +50 offset, a pinned vite, and the slots that own the files', () => {
  assert.deepEqual({ ...PARAMS }, { dir: 'gallery', site: 'fe/gallery', devScript: 'dev', portOffset: 50, vite: '6.3.5', pages: 'gallery/pages', ignoredShots: 'pages/**/*.png' });
  assert.match(PARAMS.vite, /^\d+\.\d+\.\d+$/u);
  const slots = new Map(loadSlotManifest().slots.map((slot) => [slot.id, slot]));
  assert.equal(slots.get('app.gallery')?.managedBy, 'gallery');
  assert.equal(slots.get('app.gallery')?.presence, 'optional', 'a manifest minor never makes a slot required; the rule is what requires the gallery');
  assert.equal(slots.get('app.gallery-shots')?.tracked, 'ignored');
  assert.equal(slots.get('app.gallery-explain')?.tracked, 'tracked', 'explain.md is source, the PNGs beside it are not');
  assert.equal(galleryPort(3100, PARAMS), 3150);
  assert.equal(galleryPort(3000, PARAMS), 3050);
  assert.equal(galleryPort(null, PARAMS), null);
});

const EXPLAIN_CODES = ['HFS_APP_GALLERY_EXPLAIN_MISSING', 'HFS_APP_GALLERY_FRONT_MATTER', 'HFS_APP_GALLERY_SCREEN_FILE', 'HFS_APP_GALLERY_LINKS'];

test('the rule is wired: its codes ship with the check and its finder runs', () => {
  for (const code of ['HFS_APP_GALLERY_MISSING', ...EXPLAIN_CODES]) assert.ok(A15_CODES.includes(code), code);
  assert.ok(FINDERS.includes(appGalleryFindings));
});

test('a scaffold writes the site fe/gallery on base + 50 and no root gallery, and the gate is green', async (t) => {
  const root = starter(t);
  for (const file of SITE_FILES) assert.ok(fs.existsSync(at(root, 'fe', 'gallery', file)), file);
  assert.equal(fs.existsSync(at(root, 'gallery')), false);
  const base = scaffoldBasePort('demo');
  const pkg = JSON.parse(read(root, 'fe/gallery/package.json'));
  assert.equal(pkg.name, 'demo-gallery');
  assert.deepEqual(pkg.scripts, { dev: `starci test gallery dev --port ${base + 50}`, live: `starci test gallery live --port ${base + 50}`, build: 'starci test gallery build' });
  assert.equal(pkg.devDependencies['@starci/gallery'], (specPins()['@starci/gallery'] as { version: string }).version);
  const config = read(root, 'fe/gallery/gallery.config.ts');
  assert.match(config, /import \{ defineGallery \} from "@starci\/gallery"/u);
  assert.match(config, /title: "demo",\s+locale: "vi"/u);
  assert.doesNotMatch(config, /\{\{/u);
  assert.deepEqual(findings(root, []), []);
  assert.deepEqual(await drift(root), [], 'the starter equals its templates');
});

test('an app that keeps a screen gets the managed root gallery, a thin config over @starci/gallery', async (t) => {
  const root = await screenApp(t);
  for (const file of GALLERY_FILES) assert.doesNotMatch(read(root, `gallery/${file}`), /\{\{/u, `no template variable leaks into ${file}`);
  const config = read(root, 'gallery/vite.config.js');
  assert.match(config, /import \{ defineGallery \} from "@starci\/gallery\/vite"/u);
  assert.match(config, /app: "demo"/u);
  assert.match(read(root, 'gallery/index.html'), /src="\/@starci-gallery\/main\.js"/u, "the entry is the package's");
  assert.equal(JSON.parse(read(root, 'gallery/package.json')).scripts.dev, `vite build && vite preview --port ${scaffoldBasePort('demo') + 50} --strictPort`);
  assert.deepEqual(await drift(root), []);
});

test('no site at all is HFS_APP_GALLERY_MISSING and names the check that shows its files', (t) => {
  const root = starter(t);
  fs.rmSync(at(root, 'fe', 'gallery'), { recursive: true });
  const [missing, ...rest] = findings(root);
  assert.equal(missing?.code, 'HFS_APP_GALLERY_MISSING');
  assert.equal(missing?.level, 'error');
  assert.match(missing?.message ?? '', /write the files `starci app check` shows/u);
  assert.match(missing?.message ?? '', /port \d+50\b/u);
  assert.deepEqual(rest.map((finding) => finding.code), [], 'the missing folder is one finding');
});

test('one missing file of the site or of a screen gallery is named', async (t) => {
  const root = starter(t);
  fs.rmSync(at(root, 'fe', 'gallery', 'gallery.config.ts'));
  assert.match(findings(root)[0]?.message ?? '', /missing fe\/gallery\/gallery\.config\.ts/u);
  const screens = await screenApp(t);
  fs.rmSync(at(screens, 'gallery', 'vite.config.js'));
  const [missing] = findings(screens);
  assert.equal(missing?.code, 'HFS_APP_GALLERY_MISSING');
  assert.match(missing?.message ?? '', /missing gallery\/vite\.config\.js/u);
});

test('an app that declares no basePort cannot get a gallery port: the gate asks for the base, never guesses', (t) => {
  const root = starter(t);
  const stack = at(root, '.starcistacks', 'application-stacks.yaml');
  fs.writeFileSync(stack, read(root, '.starcistacks/application-stacks.yaml').replace(/^\s+basePort: \d+\n/mu, ''));
  assert.equal(declaredBasePort(parseYaml(read(root, '.starcistacks/application-stacks.yaml'))), null);
  fs.rmSync(at(root, 'fe', 'gallery'), { recursive: true });
  assert.match(findings(root)[0]?.message ?? '', /declare environments\.dev\/<stack>\.local\.basePort/u);
});

test('only an app root is judged', (t) => {
  const root = starter(t);
  fs.rmSync(at(root, 'fe', 'gallery'), { recursive: true });
  assert.deepEqual(appGalleryFindings({ repoRoot: root, repo: { kind: 'app' } as never, isRoot: false }), []);
  assert.deepEqual(appGalleryFindings({ repoRoot: root, repo: { kind: 'be' } as never, isRoot: true }), []);
});

test('the check shows an existing app the whole text of each gallery file it lacks, and the lines of a hand edit', async (t) => {
  const root = starter(t);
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
  assert.deepEqual(codes(findings(root)), [], 'the records stand beside their components: the files of the site give and take none');
});

test('the dev stack starts the gallery on base + 50 next to web and api, with its install, a readiness row and an origin', (t) => {
  const root = starter(t);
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
  assert.equal(galleryAllowedHosts([]), '[]');
  assert.equal(galleryAllowedHosts(['a.example.org']), '["a.example.org"]');
});

test('a declared gallery tunnel host reaches `dev` as --allow-host, never `live`, and the stack routes it to the gallery port', async (t) => {
  const root = starter(t);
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

test('the gallery process joins only an app that has a gallery and a base port, and never replaces one the app declares', (t) => {
  const root = starter(t);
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
  assert.ok(files.includes('fe/gallery/package.json'));
  const mine = checkRepo({ repoRoot: root, harness: HARNESS, pins: specPins(HARNESS), files }).findings.filter((finding) => /^(?:fe\/)?gallery(?:\/|$)/u.test(finding.path ?? '') || /GALLERY|HFS_DOC_/u.test(finding.code));
  assert.deepEqual(mine.map((finding) => `${finding.code} ${finding.path}`), []);
});

// The gallery's words follow the app's default locale (its i18n routing source): vi renders Vietnamese, en renders English, en is the fallback.
const ROUTING = 'fe/apps/web/src/modules/i18n/routing.ts';
const setDefaultLocale = (root: string, locale: string): void => {
  const file = at(root, ...ROUTING.split('/'));
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/(DEFAULT_LOCALE[^=\n]*= )"[a-z]+"/u, `$1"${locale}"`));
};

test('the gallery language is the default locale of the app: vi and en have a table, anything else falls back to en', () => {
  assert.equal(galleryLocale('vi'), 'vi');
  assert.equal(galleryLocale('vi-VN'), 'vi');
  assert.equal(galleryLocale('EN'), 'en');
  assert.equal(galleryLocale('fr'), 'en');
  assert.equal(galleryLocale(null), 'en');
  assert.equal(galleryLocale(undefined), 'en');
  assert.equal(declaredDefaultLocale('export const DEFAULT_LOCALE: X["defaultLocale"] = "vi"\n'), 'vi');
  assert.equal(declaredDefaultLocale("defineI18n({ locales: LOCALES, defaultLocale: 'en' })"), 'en');
  assert.equal(declaredDefaultLocale('export const nothing = 1'), null);
  for (const locale of Object.keys(GALLERY_LABELS)) assert.deepEqual(Object.keys(GALLERY_LABELS[locale] ?? {}).sort(), Object.keys(GALLERY_LABELS['en'] ?? {}).sort(), `${locale} has every label`);
  assert.notEqual(galleryTexts('vi', 'demo', 3050)['galleryTitle'], galleryTexts('en', 'demo', 3050)['galleryTitle']);
});

test(`a app whose default locale is vi gets a Vietnamese gallery, one whose is en an English one, and a locale that changed is drift`, async (t) => {
  const root = await screenApp(t);
  // the scaffold default is vi
  assert.equal(read(root, 'gallery/index.html').includes('<html lang="vi">'), true);
  assert.match(read(root, 'gallery/index.html'), /<title>Th\u01b0 vi\u1ec7n \u1ea3nh demo<\/title>/u);
  assert.match(read(root, 'gallery/vite.config.js'), /locale: "vi"/u, "the app words are the package's, chosen by this locale");
  assert.match(read(root, 'gallery/README.md'), /^# Th\u01b0 vi\u1ec7n \u1ea3nh demo$/mu);
  assert.match(read(root, 'gallery/README.md'), /http:\/\/localhost:\d+ \(c\u1ed5ng g\u1ed1c/u);
  assert.doesNotMatch(read(root, 'gallery/README.md'), /\{\w+\}|\{\{/u);
  assert.deepEqual(await drift(root), [], 'the vi gallery equals the templates of the vi app');
  // the app moves to en: the managed vi files drift per locale
  setDefaultLocale(root, 'en');
  assert.notDeepEqual(await drift(root), [], 'a vi gallery under an en app is drift');
  await apply(root);
  assert.equal(read(root, 'gallery/index.html').includes('<html lang="en">'), true);
  assert.match(read(root, 'gallery/index.html'), /<title>demo gallery<\/title>/u);
  assert.match(read(root, 'gallery/vite.config.js'), /locale: "en"/u);
  assert.match(read(root, 'gallery/README.md'), /^# demo gallery$/mu);
  assert.deepEqual(await drift(root), []);
  // a locale without a table falls back to en
  setDefaultLocale(root, 'fr');
  assert.deepEqual(await drift(root), [], 'fr has no table, so the English gallery stays right');
  assert.deepEqual(findings(root, []), []);
});

// ---- the explanation of every page (contexts/media/gallery/explain-regions.yaml) ----

const EXPLAIN_OK = [
  '---', 'title: Inbox today', 'route: /inbox/today', 'area: inbox', '---', '',
  'Intro line.', '',
  '## Input on the pink well',
  'Vì sao: a single field is not a group, so no card (flat-fields law).',
  'Luật: flat-fields.',
  'Grammar: `Field` + `TextField`, story Form/Basic.', '',
  '## Header band',
  '- **Vì sao:** the band never scrolls away;',
  '  text flush left.',
  '- **Luật:** page-header-left.',
  '- **Grammar:** `Page` `header`.', '',
].join('\n');
/** Writes `gallery/pages/<area>/<page>/` with `shots` PNG names and, when `explain` is a string, its explain.md; returns the page folder. */
function page(root: string, area: string, name: string, shots: string[], explain: string | null): string {
  const dir = at(root, 'gallery', 'pages', area, name);
  fs.mkdirSync(dir, { recursive: true });
  for (const shot of shots) {
    fs.mkdirSync(path.dirname(at(dir, ...shot.split('/'))), { recursive: true });
    fs.writeFileSync(at(dir, ...shot.split('/')), 'png');
  }
  if (explain !== null) fs.writeFileSync(at(dir, 'explain.md'), explain);
  return dir;
}
const codes = (list: { code: string }[]): string[] => list.map((finding) => finding.code);

test('explain.md is read as front matter and regions: the three lines, bullets, bold, wrapped values and the verdict words', () => {
  const parsed = parseExplain(EXPLAIN_OK);
  assert.deepEqual(parsed.meta, { title: 'Inbox today', route: '/inbox/today', area: 'inbox' });
  assert.equal(parsed.intro, 'Intro line.');
  assert.deepEqual(parsed.regions.map((region) => region.name), ['Input on the pink well', 'Header band']);
  assert.equal(parsed.regions[1]?.fields['Vì sao'], 'the band never scrolls away; text flush left.');
  assert.equal(parsed.regions[1]?.fields['Grammar'], '`Page` `header`.');
  assert.deepEqual(parsed.regions.flatMap((region) => region.problems), []);
  assert.deepEqual(missingFrontMatter(parsed), []);
  assert.deepEqual(missingFrontMatter(parseExplain('# Only a title\n## R\nVì sao: x\nGrammar: y')), ['title', 'route', 'area']);
  const verdicts = parseExplain('## A\nVì sao: CHƯA RÕ\nGrammar: `X`\n## B\nVì sao: SAI, the law says flat\nGrammar: `X`\n## C\nVì sao: sai lệch is a word, not a verdict\nGrammar: `X`\n## D\nVì sao: ok\nGrammar:\n## E\nLuật: only a law');
  assert.deepEqual(verdicts.regions.map((region) => region.problems), [
    [{ kind: 'unclear', field: 'Vì sao' }], [{ kind: 'unclear', field: 'Vì sao' }], [],
    [{ kind: 'missing', field: 'Grammar' }], [{ kind: 'missing', field: 'Vì sao' }, { kind: 'missing', field: 'Grammar' }],
  ]);
  assert.deepEqual(parseExplain('## A\nV\u0069\u0300 sao: decomposed accents\nGrammar: `X`').regions[0]?.problems, [], 'a decomposed Vì is the same word');
  assert.deepEqual([...SHOT_FILES], ['1440.png', '390.png']);
  assert.deepEqual(linkTargets([{ to: 'a/b', x: 0 }, { to: 'c/d' }]), ['a/b', 'c/d']);
  assert.deepEqual(linkTargets({ links: [{ to: 'a/b' }] }), ['a/b']);
  for (const bad of [{}, 'x', [{ to: 3 }], [{ x: 1 }], [{ to: '' }], null]) assert.equal(linkTargets(bad), null, JSON.stringify(bad));
  assert.deepEqual(flowList({ login: ['a/b', 'c/d'] }), [{ name: 'login', screens: ['a/b', 'c/d'] }]);
  assert.deepEqual(flowList([{ name: 'x', screens: ['a/b'] }]), [{ name: 'x', screens: ['a/b'] }]);
  for (const bad of [[{ name: 'x' }], { x: 'a/b' }, { x: [3] }, 'x', null]) assert.equal(flowList(bad), null, JSON.stringify(bad));
});

// The reader of @starci/gallery (packages/gallery/src/explain.ts, built to dist) and the gate's reader answer alike over the same texts. Needs the package built (`npm run build` in packages/gallery).
const GALLERY_DIST = new URL('../../../../gallery/dist/explain.js', import.meta.url);
test('the gallery package reads explain.md, links and flows as the gate does: both answer alike over the same texts', { skip: !fs.existsSync(GALLERY_DIST) && 'packages/gallery is not built' }, async () => {
  const pkg = (await import(GALLERY_DIST.href)) as { parseExplain: typeof parseExplain; linkList: (json: unknown) => { to: string }[]; flowList: (json: unknown) => { name: string; screens: string[] }[]; SHOT_WIDTHS: string[] };
  const texts = [EXPLAIN_OK, '## A\nVì sao: CHƯA RÕ\nGrammar: x', '## A\r\nVì sao: SAI\r\nGrammar: `X`\r\n## B\r\nVì sao: fine', '---\ntitle: "Quoted"\n---\n## A\nGrammar: `X`', '', 'no regions at all', '## A\nVì sao: x\nGrammar: `X`\n## Phương án đã cân nhắc\n- Hai tab: loại.\n- Một Select: chọn.\n## B\nVì sao: y\nGrammar: `Y`'];
  for (const text of texts) assert.deepEqual(pkg.parseExplain(text), parseExplain(text), text.slice(0, 30));
  assert.deepEqual(pkg.SHOT_WIDTHS.map((width) => `${width}.png`).sort(), [...SHOT_FILES].sort());
  for (const json of [[{ to: 'a/b' }], { links: [{ to: 'a/b', x: 1 }] }, {}, [{ to: 1 }], null]) assert.deepEqual(pkg.linkList(json).map((link) => link.to), linkTargets(json) ?? [], JSON.stringify(json));
  for (const json of [{ a: ['x/y'] }, [{ name: 'a', screens: ['x/y'] }], { a: 'x/y' }, [{ name: 'a' }], null]) assert.deepEqual(pkg.flowList(json), flowList(json) ?? [], JSON.stringify(json));
});

test('a screen folder with shots and no explain.md is HFS_APP_GALLERY_EXPLAIN_MISSING, in the work tree where the shots are', async (t) => {
  const root = await screenApp(t);
  page(root, 'inbox', 'today', ['1440.png', '390.png'], null);
  page(root, 'inbox', 'empty-folder', [], null);
  const [finding, ...rest] = findings(root);
  assert.equal(finding?.code, 'HFS_APP_GALLERY_EXPLAIN_MISSING');
  assert.equal(finding?.level, 'error');
  assert.equal(finding?.path, 'gallery/pages/inbox/today/screen.yaml');
  assert.match(finding?.message ?? '', /has 2 shots and no screen\.yaml/u);
  assert.deepEqual(rest, [], 'a folder with no shot needs none yet');
  assert.deepEqual(galleryScreens(root, PARAMS).screens.filter((screen) => screen.area === 'inbox'), [{ area: 'inbox', screen: 'empty-folder', shots: 0, stray: [] }, { area: 'inbox', screen: 'today', shots: 2, stray: [] }]);
  page(root, 'inbox', 'today', [], EXPLAIN_OK);
  assert.deepEqual(findings(root), []);
});

test('a front matter that lacks title, route or area, or names another area than its folder, is a warning', async (t) => {
  const root = await screenApp(t);
  const body = '## Header\nVì sao: because\nGrammar: `Page`\n';
  page(root, 'inbox', 'today', ['1440.png'], `---\ntitle: T\n---\n${body}`);
  const [finding, ...rest] = findings(root);
  assert.deepEqual({ code: finding?.code, level: finding?.level }, { code: 'HFS_APP_GALLERY_FRONT_MATTER', level: 'warning' });
  assert.match(finding?.message ?? '', /lacks route, area/u);
  assert.deepEqual(rest, []);
  page(root, 'inbox', 'today', [], `---\ntitle: T\nroute: /r\narea: billing\n---\n${body}`);
  assert.match(findings(root)[0]?.message ?? '', /its area "billing" is not the folder's "inbox"/u);
  page(root, 'inbox', 'today', [], body);
  assert.deepEqual(codes(findings(root)), ['HFS_APP_GALLERY_FRONT_MATTER']);
});

test('the explanation is judged from the tracked explain.md even when CI has no shots, and a scoped run skips pages outside its scope', async (t) => {
  const root = await screenApp(t);
  page(root, 'inbox', 'today', [], '---\ntitle: T\n---\n## Header\nVì sao: because\nGrammar: `Page`\n');
  assert.deepEqual(codes(findings(root)), ['HFS_APP_GALLERY_FRONT_MATTER']);
  const scoped = appGalleryFindings({ repoRoot: root, repo: { kind: 'app' } as never, isRoot: true, inScope: (file) => !file.includes('/inbox/') });
  assert.deepEqual(scoped, []);
});

test(`a starter's whole check has no placement or doc finding for gallery pages with an explanation`, async (t) => {
  const into = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-gallery-pages-'));
  t.after(() => fs.rmSync(into, { recursive: true, force: true }));
  const { root, files: scaffolded } = scaffoldApp({ name: 'demo', harness: HARNESS, pins: specPins(HARNESS), into, presets: bundledPresets(), lock: lockedOk, initGit: init });
  page(root, 'inbox', 'today', ['1440.png', '390.png'], EXPLAIN_OK);
  await apply(root);
  const files = ['gallery/pages/inbox/today/explain.md', ...GALLERY_FILES.map((file) => `gallery/${file}`)];
  const mine = checkRepo({ repoRoot: root, harness: HARNESS, pins: specPins(HARNESS), files: [...scaffolded, ...files] }).findings.filter((finding) => /^gallery(?:\/|$)/u.test(finding.path ?? '') || /GALLERY/u.test(finding.code));
  assert.deepEqual(mine.map((finding) => `${finding.code} ${finding.path}`), []);
});

test('a screen folder holds only the two widths, explain.md and links.json: a variant name, a before folder or any other file is HFS_APP_GALLERY_SCREEN_FILE', async (t) => {
  const root = await screenApp(t);
  page(root, 'inbox', 'today', ['1440.png', '1440-open.png', 'sales-1440.png', 'before/1440.png', 'notes.txt', 'sub/390.png', '1920.png'], EXPLAIN_OK);
  const [finding, ...rest] = findings(root);
  assert.equal(finding?.code, 'HFS_APP_GALLERY_SCREEN_FILE');
  assert.equal(finding?.level, 'error');
  assert.equal(finding?.path, 'gallery/pages/inbox/today');
  for (const name of ['1440-open.png', 'sales-1440.png', 'before/', 'notes.txt', 'sub/', '1920.png']) assert.match(finding?.message ?? '', new RegExp(`"${name.replace('.', '\\.')}"`, 'u'), name);
  assert.doesNotMatch(finding?.message ?? '', /"1440\.png"/u);
  assert.deepEqual(rest, []);
  assert.equal(galleryScreens(root, PARAMS).screens.find((screen) => screen.area === 'inbox')?.shots, 1, 'only the allowed shot is counted');
  const variant = page(root, 'inbox', 'today', [], EXPLAIN_OK);
  fs.rmSync(at(variant, 'before'), { recursive: true });
  for (const name of ['1440-open.png', 'sales-1440.png', 'notes.txt', '1920.png']) fs.rmSync(at(variant, name));
  fs.rmSync(at(variant, 'sub'), { recursive: true });
  assert.deepEqual(findings(root), []);
  page(root, 'inbox', 'today-open', ['1440.png', '390.png'], EXPLAIN_OK);
  assert.deepEqual(findings(root), [], 'the open state is its own screen folder');
});

test('a file straight in pages/ or in an area folder is outside a screen folder; dot files are ignored', async (t) => {
  const root = await screenApp(t);
  page(root, 'inbox', 'today', ['1440.png'], EXPLAIN_OK);
  fs.writeFileSync(at(root, 'gallery', 'pages', 'README.md'), 'x');
  fs.writeFileSync(at(root, 'gallery', 'pages', 'inbox', '1440.png'), 'png');
  fs.writeFileSync(at(root, 'gallery', 'pages', 'inbox', '.gitkeep'), '');
  const found = findings(root);
  assert.deepEqual(found.map((finding) => `${finding.code} ${finding.path}`), ['HFS_APP_GALLERY_SCREEN_FILE gallery/pages/inbox/1440.png', 'HFS_APP_GALLERY_SCREEN_FILE gallery/pages/README.md']);
});

test('links.json and flows.json name existing screen folders; a malformed or dangling one is HFS_APP_GALLERY_LINKS', async (t) => {
  const root = await screenApp(t);
  const today = page(root, 'inbox', 'today', ['1440.png'], EXPLAIN_OK);
  page(root, 'inbox', 'detail', ['1440.png'], EXPLAIN_OK);
  fs.writeFileSync(at(today, 'links.json'), JSON.stringify([{ to: 'inbox/detail', x: 0.1, y: 0.1, w: 0.2, h: 0.1 }]));
  fs.writeFileSync(at(root, 'gallery', 'flows.json'), JSON.stringify({ open: ['inbox/today', 'inbox/detail'] }));
  assert.deepEqual(findings(root), [], 'resolving links and flows are fine');
  fs.writeFileSync(at(today, 'links.json'), JSON.stringify({ links: [{ to: 'inbox/gone' }, { to: 'inbox/detail' }, { to: 'billing/x' }] }));
  const [dangling, ...rest] = findings(root);
  assert.deepEqual({ code: dangling?.code, path: dangling?.path }, { code: 'HFS_APP_GALLERY_LINKS', path: 'gallery/pages/inbox/today/links.json' });
  assert.match(dangling?.message ?? '', /"inbox\/gone", "billing\/x", which are not screen folders/u);
  assert.deepEqual(rest, []);
  fs.writeFileSync(at(today, 'links.json'), '{ not json');
  assert.match(findings(root)[0]?.message ?? '', /is not JSON/u);
  fs.writeFileSync(at(today, 'links.json'), JSON.stringify([{ x: 1 }]));
  assert.match(findings(root)[0]?.message ?? '', /no text "to"/u);
  fs.rmSync(at(today, 'links.json'));
  fs.writeFileSync(at(root, 'gallery', 'flows.json'), JSON.stringify({ open: ['inbox/today', 'inbox/missing'], other: ['inbox/today'] }));
  const flow = findings(root);
  assert.deepEqual(flow.map((finding) => `${finding.code} ${finding.path}`), ['HFS_APP_GALLERY_LINKS gallery/flows.json']);
  assert.match(flow[0]?.message ?? '', /"inbox\/missing", which is not a screen folder/u);
  fs.writeFileSync(at(root, 'gallery', 'flows.json'), JSON.stringify({ open: 'inbox/today' }));
  assert.match(findings(root)[0]?.message ?? '', /object \{ "<flow name>"/u);
  fs.writeFileSync(at(root, 'gallery', 'flows.json'), 'nope');
  assert.match(findings(root)[0]?.message ?? '', /is not JSON/u);
});

test('the section "Phương án đã cân nhắc" is a record, not a region: the reader skips it and hasOptionsSection needs a non-empty body', () => {
  const text = '---\ntitle: T\nroute: /x\narea: a\n---\nIntro.\n\n## A\nVì sao: x\nGrammar: `X`\n\n## Phương án đã cân nhắc\n- Hai tab: loại.\n\n## B\nVì sao: y\nGrammar: `Y`\n';
  assert.deepEqual(parseExplain(text).regions.map((region) => region.name), ['A', 'B']);
  assert.equal(parseExplain(text).intro, 'Intro.');
  assert.equal(hasOptionsSection(text), true);
  assert.equal(hasOptionsSection('## Phương án đã cân nhắc\n\n## B\nVì sao: y\n'), false, 'an empty section');
  assert.equal(hasOptionsSection('## A\nVì sao: x\n'), false);
});
