// gallery-routes.mts - the routes of an app's front end, read so that a route a record names is the route of one app (`app-gallery-invalid`, contexts/media/gallery/route-app.yaml).
// A user-facing route is a Next app router `page.tsx` under `fe/apps/<app>/src/app` (slot fe.route). The route pattern of a page is its folder
// path with the structure stripped: the first `[locale]` segment (the i18n prefix), route groups `(console)`, and nothing else; a dynamic segment (`[id]`, `[...rest]`,
// `[[...rest]]`) stays, written `[id]`. A parallel slot (`@modal`), an intercepting route (`(.)photo`) and a private folder (`_parts`) own no screen of their own and are skipped.
// Two front-end apps can serve the same path (a landing and the product both serve `/`), so a route is KEYED by its app: `<app>:<path key>`. A screen names its app with the optional `app` of its
// screen.yaml; without it the app whose route tree serves the route is the screen's, else the single front-end app; two apps serving the route and no `app` is ambiguous (resolveScreenRoute).
// Matching a record's route to a page route compares KEYS: the locale prefix goes, a trailing slash goes, every dynamic segment (`[id]`, `:id`, `{id}`, `<id>`) is one
// wildcard, case is ignored, so `/workspaces/:id/agents` and `/workspaces/[workspaceId]/agents` are one screen.
import fs from 'node:fs';
import path from 'node:path';

const posix = path.posix;
const SKIP_DIRS = new Set(['node_modules', '.next', 'dist', 'build', 'coverage']);
const DYNAMIC = /^(?:\[\[?\.{3}[^\]]+\]\]?|\[[^\]]+\]|:[^/]+|\{[^}]+\}|<[^>]+>)$/u;
const LOCALE = /^(?:\[locale\]|:locale|\{locale\}|<locale>)$/u;

/** One user-facing route of the front end. */
export interface FeRoute {
  /** The pattern shown in messages: `/workspaces/[workspaceId]/agents`. */
  route: string;
  /** The comparison key: `<app>:<path key>` (`routeKey` of `route` and `app`). */
  key: string;
  /** The path key alone (`routePathKey` of `route`): what two apps serving one path share. */
  pathKey: string;
  /** The `page.tsx`, app-root relative. */
  file: string;
  /** The front-end app folder name (`web`). */
  app: string;
}

/** The comparison key of a route pattern without its app: no query or hash, no locale prefix, no trailing slash, one wildcard per dynamic segment, lower case. */
export function routePathKey(route: string): string {
  const clean = route.trim().replace(/[?#].*$/u, '');
  const segments = clean.split('/').filter((segment) => segment !== '');
  if (segments.length > 0 && LOCALE.test(segments[0] as string)) segments.shift();
  return `/${segments.map((segment) => (DYNAMIC.test(segment) ? '*' : segment.toLowerCase())).join('/')}`;
}

/** The comparison key of a route: the path key, prefixed `<app>:` when the app is given. */
export const routeKey = (route: string, app?: string): string => (app === undefined ? routePathKey(route) : `${app}:${routePathKey(route)}`);

/** The route of a page folder path relative to `src/app` (`[locale]/(console)/agents/[agentKey]`), or null when the folder owns no screen of its own. */
export function pageRoute(folder: string): string | null {
  const segments = folder.split('/').filter((segment) => segment !== '');
  const kept: string[] = [];
  for (const [index, segment] of segments.entries()) {
    if (segment.startsWith('@') || segment.startsWith('_') || /^\(\.{1,3}\)/u.test(segment)) return null;
    if (index === 0 && LOCALE.test(segment)) continue;
    if (/^\([^)]*\)$/u.test(segment)) continue;
    kept.push(segment);
  }
  return `/${kept.join('/')}`;
}

/** The directory entries of `dir`, sorted; empty when it is unreadable. */
function list(dir: string): fs.Dirent[] {
  try { return fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name)); } catch { return []; }
}

/** Every `page.tsx` folder under `dir`, relative to it. */
function pageFolders(dir: string, at = ''): string[] {
  const here = list(dir);
  const own = here.some((entry) => entry.isFile() && entry.name === 'page.tsx') ? [at] : [];
  return [...own, ...here.filter((entry) => entry.isDirectory() && !SKIP_DIRS.has(entry.name)).flatMap((entry) => pageFolders(path.join(dir, entry.name), at === '' ? entry.name : `${at}/${entry.name}`))];
}

/** The front-end app folders of the repository, `fe/apps/<app>`, that carry a `src/app` route tree. */
export function feAppFolders(repoRoot: string): string[] {
  return list(path.join(repoRoot, 'fe', 'apps')).filter((entry) => entry.isDirectory() && fs.existsSync(path.join(repoRoot, 'fe', 'apps', entry.name, 'src', 'app'))).map((entry) => `fe/apps/${entry.name}`);
}

/** The user-facing routes of the front end (one per `page.tsx`), read from the work tree; empty for an app with no front end. */
export function feRoutes(repoRoot: string): FeRoute[] {
  const routes: FeRoute[] = [];
  for (const appDir of feAppFolders(repoRoot)) {
    const appRoot = path.join(repoRoot, ...appDir.split('/'), 'src', 'app');
    for (const folder of pageFolders(appRoot)) {
      const route = pageRoute(folder);
      if (route === null) continue;
      const file = posix.join(appDir, 'src', 'app', folder, 'page.tsx');
      let text = '';
      try { text = fs.readFileSync(path.join(repoRoot, ...file.split('/')), 'utf8'); } catch { text = ''; }
      // The not-found catch-all (`[locale]/[...rest]/page.tsx` calling notFound()) renders the not-found page, which is its own screen: it is no route of the product.
      if (folder.split('/').pop()?.startsWith('[...') === true && text.includes('notFound(')) continue;
      routes.push({ route, key: routeKey(route, posix.basename(appDir)), pathKey: routePathKey(route), file, app: posix.basename(appDir) });
    }
  }
  return routes;
}

/** What `resolveScreenRoute` answers for one screen. */
export interface ScreenRoute {
  /** The key of the route the screen shows, `<app>:<path key>`; null when it names no route or two apps serve it with no `app`. */
  key: string | null;
  /** The app the screen belongs to, when it is known. */
  app: string | null;
  /** The apps that all serve the route when the screen names none of them (then `key` is null). */
  ambiguous: string[];
}

/**
 * The route of one screen, keyed by its app: the screen's own `app` first, else the app whose route tree serves the route, else (no app serves it) the single front-end app. Two or more apps
 * serving the route with no `app` given is `ambiguous`, never a guess. A screen with no `route` has no key.
 */
export function resolveScreenRoute(routes: readonly FeRoute[], meta: Readonly<Record<string, string>>): ScreenRoute {
  const route = meta['route'] ?? '';
  if (route === '') return { key: null, app: null, ambiguous: [] };
  const named = meta['app'];
  if (named !== undefined && named !== '') return { key: routeKey(route, named), app: named, ambiguous: [] };
  const path = routePathKey(route);
  const serving = [...new Set(routes.filter((entry) => entry.pathKey === path).map((entry) => entry.app))];
  if (serving.length === 1) return { key: routeKey(route, serving[0] as string), app: serving[0] as string, ambiguous: [] };
  if (serving.length > 1) return { key: null, app: null, ambiguous: serving };
  const apps = [...new Set(routes.map((entry) => entry.app))];
  return apps.length === 1 ? { key: routeKey(route, apps[0] as string), app: apps[0] as string, ambiguous: [] } : { key: null, app: null, ambiguous: [] };
}
