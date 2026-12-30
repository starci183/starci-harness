// gallery.mts - `app-gallery-invalid`: what an app wrote for its gallery is true to itself (contexts/media/gallery/app.yaml). No gallery, record or picture is ever owed:
// screen folders, links, flows and the routes a record names are judged here; shape records, the design manifest and lost regions have their own passes.
import fs from 'node:fs';
import path from 'node:path';
import { isPlainObject as plain } from '../../../engine/plain-object.mjs';
import { galleryParams } from '../gallery.mjs';
import type { GalleryParams } from '../gallery.mjs';
import { flowList, linkTargets, missingFrontMatter, SHOT_FILES } from '../gallery-explain.mjs';
import { feRoutes, resolveScreenRoute, type FeRoute } from '../gallery-routes.mjs';
import { pageAddressesOf } from '../shape-yaml.mjs';
import { shapeFindings, shapeRecords } from './gallery-shapes.mjs';
import { designFindings } from './gallery-design.mjs';
import { parseScreen, screenSource, SCREEN_FILE } from '../screen-yaml.mjs';
import { CROP_FILES } from '../shot-crops.mjs';
import { parseYaml } from '../../../engine/yaml.mjs';
import { found, readText } from './read.mjs';
import type { Parsed, Repo } from './rule-types.mjs';


/** The state shots (`empty-1440.png`) a screen.yaml lists under `shots`: the one extra a screen folder may hold (contexts/media/screen-record/fields.yaml). */
function stateShotNames(dir: string): Set<string> {
  try {
    const doc = parseYaml(fs.readFileSync(path.join(dir, SCREEN_FILE), 'utf8')) as { shots?: unknown } | null;
    return new Set(plain(doc?.shots) ? Object.keys(doc?.shots as object).filter((key) => /^[a-z0-9]+(?:-[a-z0-9]+)*-(?:1440|390)$/u.test(key)).map((key) => `${key}.png`) : []);
  } catch { return new Set(); }
}

/** One screen folder, `pages/<area>/<screen>/`, as the work tree holds it. */
export interface GalleryScreen {
  area: string;
  screen: string;
  /** Shot PNGs found. */
  shots: number;
  /** Entries the layout does not allow: a file name outside the three widths, explain.md and links.json, or any folder. */
  stray: string[];
}

/**
 * The screen folders under the pages folder, `<area>/<screen>`, read from the work tree (the shots are never tracked). A screen folder holds only `1440.png`, `390.png`,
 * `explain.md` and `links.json` (and the full-resolution crops `starci test ui-audit` writes beside the shots, `<width>-first.png` and `<width>-header.png`): anything else (`1440-open.png`, `sales-1440.png`, a folder such as `before/`) is stray, since a state or an agent is its own folder.
 * A file straight in the pages folder or in an area folder is loose (it belongs in a screen folder). Dot files are ignored.
 */
export function galleryScreens(repoRoot: string, params: GalleryParams): { screens: GalleryScreen[]; loose: string[] } {
  const list = (dir: string): fs.Dirent[] => {
    try { return fs.readdirSync(dir, { withFileTypes: true }).filter((entry) => !entry.name.startsWith('.')).sort((a, b) => a.name.localeCompare(b.name)); } catch { return []; }
  };
  const root = path.join(repoRoot, ...params.pages.split('/'));
  const screens: GalleryScreen[] = [];
  const loose: string[] = [];
  const allowed = new Set([...SHOT_FILES, ...CROP_FILES, 'explain.md', SCREEN_FILE, 'links.json']);
  for (const top of list(root)) {
    if (!top.isDirectory()) { loose.push(top.name); continue; }
    for (const entry of list(path.join(root, top.name))) {
      if (!entry.isDirectory()) { loose.push(`${top.name}/${entry.name}`); continue; }
      const dir = path.join(root, top.name, entry.name);
      const screen: GalleryScreen = { area: top.name, screen: entry.name, shots: 0, stray: [] };
      const stateShots = stateShotNames(dir);
      for (const item of list(dir)) {
        if (item.isFile() && (allowed.has(item.name) || stateShots.has(item.name))) {
          if (item.name.endsWith('.png')) screen.shots++;
        } else screen.stray.push(`${item.name}${item.isDirectory() ? '/' : ''}`);
      }
      screens.push(screen);
    }
  }
  return { screens, loose };
}

/** Region names for a message: the first six quoted, then how many more. */
const named = (regions: readonly string[]): string => `${regions.slice(0, 6).map((name) => `"${name}"`).join(', ')}${regions.length > 6 ? `, and ${regions.length - 6} more` : ''}`;

/** The parsed JSON of a file, `absent` when the file does not exist, `invalid` when it is not JSON. */
function jsonOf(repoRoot: string, file: string): { kind: 'absent' } | { kind: 'invalid' } | { kind: 'ok'; value: unknown } {
  const text = readText(repoRoot, file);
  if (text === null) return { kind: 'absent' };
  try { return { kind: 'ok', value: JSON.parse(text) as unknown }; } catch { return { kind: 'invalid' }; }
}

/** The ids in `ids` that name no screen, as one message fragment. */
const dangling = (ids: readonly string[], known: ReadonlySet<string>): string[] => [...new Set(ids.filter((id) => !known.has(id)))];

/** A route a screen or a shape record says it is seen at, which two apps both serve: the record names the one with `app` (contexts/media/gallery/route-app.yaml). */
function routeFindings(repoRoot: string, params: GalleryParams, screens: readonly GalleryScreen[]) {
  const routes: FeRoute[] = feRoutes(repoRoot);
  const ambiguous: Array<{ id: string; file: string; apps: string[]; route: string }> = [];
  for (const { area, screen } of screens) {
    const source = screenSource(`${params.pages}/${area}/${screen}`, (rel) => readText(repoRoot, rel));
    const resolved = resolveScreenRoute(routes, source?.explanation.meta ?? {});
    if (resolved.ambiguous.length > 0 && source !== null) ambiguous.push({ id: `${area}/${screen}`, file: source.file, apps: resolved.ambiguous, route: source.explanation.meta['route'] ?? '' });
  }
  // the app of a page record is the one it stands in (contexts/media/shape/record.yaml)
  for (const { id, kind, app, file, doc } of shapeRecords(repoRoot, params)) {
    for (const at of doc === null ? [] : pageAddressesOf(doc, kind)) {
      const resolved = resolveScreenRoute(routes, { route: at, ...(app === null ? {} : { app }) });
      if (resolved.ambiguous.length > 0) ambiguous.push({ id, file, apps: resolved.ambiguous, route: at });
    }
  }
  return ambiguous.map((entry) => found('HFS_APP_GALLERY_ROUTE_AMBIGUOUS', entry.file, `the screen ${entry.id} shows ${entry.route}, which the apps ${entry.apps.join(' and ')} both serve: set \`app\` in its record to the one it shows (contexts/media/gallery/route-app.yaml)`, { local: true }));
}

/**
 * Findings of the pages (contexts/media/gallery/screen-folder.yaml): the layout of every screen folder, a screen.yaml or explain.md beside any shot with its front matter, the targets of every links.json and of flows.json.
 */
function explainFindings(repoRoot: string, params: GalleryParams, inScope: (file: string) => boolean) {
  const findings = [];
  const { screens, loose } = galleryScreens(repoRoot, params);
  const known = new Set([...screens.map((entry) => `${entry.area}/${entry.screen}`), ...shapeRecords(repoRoot, params).map((record) => record.id)]);
  const missingScreens = (list: string[]): string => `${named(list)}, which ${list.length === 1 ? 'is not a screen folder' : 'are not screen folders'} of ${params.pages}/`;
  for (const name of loose) {
    const file = `${params.pages}/${name}`;
    if (inScope(file)) findings.push(found('HFS_APP_GALLERY_SCREEN_FILE', file, `${file} sits outside a screen folder: a file belongs in ${params.pages}/<area>/<screen>/ (contexts/media/gallery/screen-folder.yaml)`));
  }
  for (const { area, screen, stray } of screens) {
    const folder = `${params.pages}/${area}/${screen}`;
    const file = `${folder}/explain.md`;
    if (!inScope(file) && !inScope(`${folder}/${SCREEN_FILE}`)) continue;
    if (stray.length > 0) findings.push(found('HFS_APP_GALLERY_SCREEN_FILE', folder, `${folder} holds ${stray.map((name) => `"${name}"`).join(', ')}: a screen folder holds only ${[...SHOT_FILES, SCREEN_FILE, 'links.json'].join(', ')} (and the state shots its screen.yaml lists) and no folder; a state or an agent variant is its own screen folder (contexts/media/gallery/screen-folder.yaml)`));
    const links = jsonOf(repoRoot, `${folder}/links.json`);
    if (links.kind === 'invalid') findings.push(found('HFS_APP_GALLERY_LINKS', `${folder}/links.json`, `${folder}/links.json is not JSON (contexts/media/gallery/links-and-flows.yaml)`));
    else if (links.kind === 'ok') {
      const targets = linkTargets(links.value);
      if (targets === null) findings.push(found('HFS_APP_GALLERY_LINKS', `${folder}/links.json`, `${folder}/links.json is a list (or { "links": [...] }) of { "to": "<area>/<screen>", "x", "y", "w", "h" } hotspots; an entry has no text "to" (contexts/media/gallery/links-and-flows.yaml)`));
      else if (dangling(targets, known).length > 0) findings.push(found('HFS_APP_GALLERY_LINKS', `${folder}/links.json`, `${folder}/links.json points at ${missingScreens(dangling(targets, known))} (contexts/media/gallery/links-and-flows.yaml)`));
    }
    const source = screenSource(folder, (rel) => readText(repoRoot, rel));
    if (source === null) continue;
    if (source.kind === 'yaml') {
      if (readText(repoRoot, file) !== null) findings.push(found('HFS_APP_GALLERY_SCREEN_FILE', file, `${folder} holds both ${SCREEN_FILE} and explain.md: ${SCREEN_FILE} replaces explain.md, delete it (contexts/media/screen-record/fields.yaml)`));
      const parsed = parseScreen(readText(repoRoot, source.file) ?? '', `${area}/${screen}`);
      // the one UI-audit requirement left: the screen.yaml is well formed, its audit block included; what the audit found is evidence, not a finding
      const invalid = parsed.parseError !== null ? [parsed.parseError] : [...parsed.doc, ...parsed.audit];
      if (invalid.length > 0) findings.push(found('HFS_APP_GALLERY_SCREEN_INVALID', source.file, `${source.file} ${invalid.slice(0, 6).join('; ')}${invalid.length > 6 ? `; and ${invalid.length - 6} more` : ''} (contexts/media/screen-record/fields.yaml)`));
    }
    const explanation = source.explanation;
    const lacking = missingFrontMatter(explanation);
    const declared = explanation.meta['area'] ?? '';
    const problems = [...(lacking.length > 0 ? [`the front matter lacks ${lacking.join(', ')}`] : []), ...(declared !== '' && declared !== area ? [`its area "${declared}" is not the folder's "${area}"`] : [])];
    if (problems.length > 0) findings.push(found('HFS_APP_GALLERY_FRONT_MATTER', source.file, `${file}: ${problems.join('; ')} (contexts/media/gallery/explain-regions.yaml)`, { level: 'warning' }));
  }
  const flowsFile = `${params.dir}/flows.json`;
  if (inScope(flowsFile)) {
    const flows = jsonOf(repoRoot, flowsFile);
    if (flows.kind === 'invalid') findings.push(found('HFS_APP_GALLERY_LINKS', flowsFile, `${flowsFile} is not JSON (contexts/media/gallery/links-and-flows.yaml)`));
    else if (flows.kind === 'ok') {
      const list = flowList(flows.value);
      if (list === null) findings.push(found('HFS_APP_GALLERY_LINKS', flowsFile, `${flowsFile} is an object { "<flow name>": ["<area>/<screen>", ...] } (or a list of { "name", "screens" }) of ordered screen ids (contexts/media/gallery/links-and-flows.yaml)`));
      else if (dangling(list.flatMap((flow) => flow.screens), known).length > 0) findings.push(found('HFS_APP_GALLERY_LINKS', flowsFile, `${flowsFile} names ${missingScreens(dangling(list.flatMap((flow) => flow.screens), known))} (contexts/media/gallery/links-and-flows.yaml)`));
    }
  }
  return findings;
}

/** Findings of `app-gallery-invalid` at the app root. */
export function appGalleryFindings({ repoRoot, repo, isRoot, inScope = () => true, manifest }: { repoRoot: string; repo: Repo; isRoot: boolean; all?: string[]; inScope?: (file: string) => boolean; manifest?: Parsed }) {
  if (repo?.kind !== 'app' || isRoot === false) return [];
  const params = galleryParams(manifest);
  const { screens } = galleryScreens(repoRoot, params);
  return [...explainFindings(repoRoot, params, inScope), ...routeFindings(repoRoot, params, screens), ...designFindings(repoRoot), ...shapeFindings(repoRoot, params)];
}
