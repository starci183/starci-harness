// `app-gallery-invalid`, routes and change coupling (rules/gallery.mts routeFindings, rules/gallery-coupling.mts, gallery-routes.mts; contexts/app/brand.md):
// no route is owed a record; a screen folder whose route two apps serve must name its app.
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { bundledPresets } from '../../../../../managed/index.mjs';
import { scaffoldApp, starterDeclaration } from '../../../../../scaffold/app.mjs';
import type { LockResult } from '../../../../../scaffold/app.mjs';
import { init } from '../../../api/git/init.mjs';
import { appGalleryFindings } from './gallery.mjs';
import { changedSince } from './gallery-coupling.mjs';
import { feRoutes, pageRoute, routeKey } from '../../gallery/gallery-routes.mjs';
import { loadSlotManifest } from '../../slot/slots.mjs';
import { specPins } from '../../../../../test/helpers/spec-pins.mjs';

const HARNESS = { version: '1.1.0-alpha.3' };
const lockedOk = (root: string): LockResult => {
  fs.writeFileSync(path.join(root, 'package-lock.json'), '{}\n');
  return { ok: true };
};
const at = (root: string, ...parts: string[]): string => path.join(root, ...parts);
const write = (root: string, file: string, text: string): void => {
  fs.mkdirSync(path.dirname(at(root, ...file.split('/'))), { recursive: true });
  fs.writeFileSync(at(root, ...file.split('/')), text);
};

function starter(t: TestContext): string {
  const into = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-gallery-routes-'));
  t.after(() => fs.rmSync(into, { recursive: true, force: true }));
  return scaffoldApp({ name: 'demo', harness: HARNESS, pins: specPins(HARNESS), into, presets: bundledPresets(), lock: lockedOk, initGit: init }).root;
}
const findings = (root: string) => appGalleryFindings({ repoRoot: root, repo: { kind: 'app' } as never, isRoot: true, all: [] });
const explain = (route: string, area = 'agents'): string => `---\ntitle: T\nroute: ${route}\narea: ${area}\n---\n## Header\nVì sao: because\nLuật: l\nGrammar: \`Page\`\n`;

const AGENTS = 'fe/apps/web/src/app/[locale]/workspaces/[workspaceId]/(console)/agents';
const DETAIL = `${AGENTS}/[agentKey]/page.tsx`;
const FEATURE = 'fe/apps/web/src/features/pages/AgentProfilePage';
const PAGE_TEXT = (feature: string): string => `import { ${feature} } from "@/features/pages/${feature}"\nexport default ${feature}\n`;

/** The routes of a Next app router tree become one key each; the locale prefix, the groups, parallel slots and private folders are not part of a route. */
test('a route is its page folder without the locale, the groups, a parallel slot or a private folder; a dynamic segment is one wildcard in the key', () => {
  assert.equal(pageRoute('[locale]'), '/');
  assert.equal(pageRoute('[locale]/(console)/agents/[agentKey]'), '/agents/[agentKey]');
  assert.equal(pageRoute('[locale]/workspaces/[workspaceId]/(console)/settings'), '/workspaces/[workspaceId]/settings');
  assert.equal(pageRoute('[locale]/@modal/photo'), null);
  assert.equal(pageRoute('[locale]/(.)photo'), null);
  assert.equal(pageRoute('[locale]/_parts/x'), null);
  assert.equal(routeKey('/workspaces/[workspaceId]/agents/[agentKey]'), routeKey('/workspaces/:id/agents/:key/'));
  assert.equal(routeKey('/[locale]/Agents/{key}?tab=a#x'), '/agents/*');
  assert.equal(routeKey('/docs/[...slug]'), '/docs/*');
  assert.equal(routeKey(''), '/');
});

test('the slots of a gallery of screens are declared', () => {
  const slots = new Map(loadSlotManifest().slots.map((slot) => [slot.id, slot]));
  // gallery/look.json is the app's declaration of how its running stack is looked at (starci test look): a tracked file of its own, never an undeclared one.
  assert.equal(slots.get('app.gallery-look')?.path, 'gallery/look.json');
  assert.equal(slots.get('app.gallery-look')?.tracked, 'tracked');
  assert.equal(slots.get('app.gallery-look')?.presence, 'optional');
  assert.equal(slots.get('app.gallery-shoot')?.path, 'gallery/{shoot.json,fixtures/**,screens/**/*.state.json}');
  assert.equal(slots.get('app.gallery-shoot')?.tracked, 'tracked');
  assert.equal(slots.get('app.gallery-shoot')?.presence, 'optional');
  assert.equal(slots.get('app.gallery-session')?.path, 'gallery/.session/**');
  assert.equal(slots.get('app.gallery-session')?.tracked, 'ignored');
  assert.equal(slots.get('app.gallery-session')?.presence, 'optional');
});

test('a route in no record is no finding, in a starter, in a new page and beside a written screen', (t) => {
  const root = starter(t);
  const routes = feRoutes(root);
  assert.deepEqual(routes.map((route) => route.route).sort(), ['/', '/auth/confirm', '/auth/forgot', '/auth/resend', '/auth/reset', '/auth/signup']);
  assert.deepEqual(findings(root), []);
  write(root, `${AGENTS}/page.tsx`, 'export default () => null\n');
  write(root, DETAIL, PAGE_TEXT('AgentProfilePage'));
  assert.deepEqual(findings(root), []);
  write(root, 'gallery/pages/agents/list/explain.md', explain('/workspaces/:workspaceId/agents'));
  write(root, 'gallery/pages/agents/profile/1440.png', 'png');
  assert.deepEqual(findings(root), []);
});

test('an app with no front end has no routes', (t) => {
  const root = starter(t);
  fs.rmSync(at(root, 'fe'), { recursive: true });
  assert.deepEqual(feRoutes(root), []);
  assert.deepEqual(findings(root), []);
});

const gitEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')));
const git = (cwd: string, ...args: string[]): string => {
  const run = spawnSync('git', args, { cwd, encoding: 'utf8', env: gitEnv, windowsHide: true });
  assert.equal(run.status, 0, `git ${args.join(' ')}: ${run.stderr}`);
  return run.stdout;
};

test('the range since the base names every changed file, a missing base none', (t) => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-gallery-coupling-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  git(root, 'init', '-q', '-b', 'main');
  git(root, 'config', 'user.email', 'a@b.c');
  git(root, 'config', 'user.name', 'n');
  git(root, 'config', 'commit.gpgsign', 'false');
  write(root, 'hfs.json', `${JSON.stringify(starterDeclaration('fixture', undefined), null, 2)}\n`);
  write(root, `${FEATURE}/index.tsx`, 'export const AgentProfilePage = () => null\n');
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'one');
  const base = git(root, 'rev-parse', 'HEAD').trim();
  write(root, `${FEATURE}/index.tsx`, 'export const AgentProfilePage = () => 1\n');
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'two');
  assert.deepEqual(changedSince(root, base), [`${FEATURE}/index.tsx`]);
  assert.deepEqual(changedSince(root, null), []);
});

// ---- routes keyed by app: two apps serving "/" (a landing and the product) stay apart
const HOME_WEB = 'fe/apps/web/src/features/pages/HomePage';
const HOME_LANDING = 'fe/apps/landing/src/features/pages/LandingPage';
function twoAppsServingRoot(t: TestContext, webApp?: string): string {
  const root = starter(t);
  write(root, 'fe/apps/web/src/app/[locale]/page.tsx', PAGE_TEXT('HomePage'));
  write(root, `${HOME_WEB}/index.tsx`, 'export const HomePage = () => null\n');
  write(root, 'fe/apps/landing/src/app/[locale]/page.tsx', PAGE_TEXT('LandingPage'));
  write(root, `${HOME_LANDING}/index.tsx`, 'export const LandingPage = () => null\n');
  write(root, 'gallery/pages/learn/home/explain.md', explain('/', 'learn').replace('area: learn', `area: learn${webApp === undefined ? '' : `\napp: ${webApp}`}`));
  write(root, 'gallery/pages/site/landing/explain.md', explain('/', 'site').replace('area: site', 'area: site\napp: landing'));
  return root;
}

test('two apps serving "/" are two routes: a change in one app\'s page marks only that app\'s screen, and a screen naming no app is ambiguous', (t) => {
  const root = twoAppsServingRoot(t, 'web');
  assert.deepEqual([...new Set(feRoutes(root).filter((route) => route.route === '/').map((route) => route.key))].sort(), ['landing:/', 'web:/']);
  assert.deepEqual(findings(root).filter((finding) => finding.code === 'HFS_APP_GALLERY_ROUTE_AMBIGUOUS' && /learn\/home|site\/landing/u.test(finding.message)), [], 'a screen that names its app is never ambiguous');
  const ambiguous = twoAppsServingRoot(t);
  const [first] = findings(ambiguous).filter((finding) => finding.code === 'HFS_APP_GALLERY_ROUTE_AMBIGUOUS' && /learn\/home/u.test(finding.message));
  assert.match(first?.message ?? '', /gallery\/pages\/learn\/home\/explain\.md|learn\/home/u);
  assert.match(first?.message ?? '', /landing and web|web and landing/u);
});
