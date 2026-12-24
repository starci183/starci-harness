// gallery-shapes.mts - R395, the gallery by shape (contexts/media/shape/record.yaml): `gallery/shapes/{blocks,pages,layouts,overlays}/<Name>/shape.yaml` lists what a
// thing is made of in each of its shapes. Loading is the skeleton of a shape and a failed read is a mark on the page: neither is a shape. The findings:
//   HFS_APP_GALLERY_SHAPE_INVALID    a record is not YAML or not its shape, two of its shapes have the same parts, or a path or a screen it names does not exist (an error);
//   HFS_APP_GALLERY_SHAPE_MISSING    a folder of `components/blocks` that no block record names in `source` or `with`; judged once the app keeps `gallery/shapes`, and localOnly:
//                                    a warning in `--env local`, an error in `--env prod`, as the coverage of contexts/media/gallery/route-coverage.yaml.
import fs from 'node:fs';
import path from 'node:path';
import { isPlainObject as plain } from '../../../engine/plain-object.mjs';
import { parseYaml } from '../../../engine/yaml.mjs';
import type { GalleryParams } from '../gallery.mjs';
import { DATA_DIR, isPictured, recordOf, recordProblems, SHAPE_FILE, SHAPE_KINDS, SHAPE_SCHEMA, type RecordWorld, type ShapeKind } from '../shape-yaml.mjs';
import { found, readText } from './read.mjs';

export { SHAPE_FILE, SHAPE_KINDS, type ShapeKind };

/** The folder of the shapes inside the gallery folder. */
export const SHAPES_DIR = 'shapes';

const KEBAB = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;
const NO_SHAPE = /(?:^|-)(?:loading|skeleton|error|failed|offline|not-found)$/u;
const RECORD_KEYS = new Set(['schema', 'kind', 'title', 'source', 'with', 'component', 'select', 'screen', 'shapes']);
const SHAPE_KEYS = new Set(['id', 'title', 'parts', 'covers', 'loading', 'widths', 'screen', 'select', 'state']);

const text = (value: unknown): value is string => typeof value === 'string' && value.trim() !== '';
const texts = (value: unknown): value is string[] => Array.isArray(value) && value.length > 0 && value.every(text);
const partsKey = (parts: readonly string[]): string => parts.map((part) => part.trim().toLowerCase()).sort().join('|');

/** What a record is checked against: whether a repository path, a sample and (schema 1) a gallery screen exist. */
export interface ShapeWorld extends RecordWorld {
  screen: (id: string) => boolean;
}

/** The problems of one shape; `known` holds the shapes before it, by id and by parts. */
function shapeProblems(value: unknown, index: number, recordScreen: unknown, known: { ids: Set<string>; parts: Map<string, string> }, world: ShapeWorld): string[] {
  if (!plain(value)) return [`shapes[${index}] is not a map`];
  const shape = value as Record<string, unknown>;
  const id = text(shape['id']) ? shape['id'] : '';
  if (!KEBAB.test(id)) return [`shapes[${index}].id "${id}" is not kebab case`];
  const problems: string[] = [];
  const extra = Object.keys(shape).filter((key) => !SHAPE_KEYS.has(key));
  if (extra.length > 0) problems.push(`${id} has unknown keys ${extra.join(', ')}`);
  if (known.ids.has(id)) problems.push(`names the shape ${id} twice`);
  known.ids.add(id);
  if (NO_SHAPE.test(id)) problems.push(`${id}: loading and a failed read are no shapes; the skeleton is \`loading: true\` on the shape it borrows`);
  if (!text(shape['title'])) problems.push(`${id} has no title`);
  if (!texts(shape['parts'])) problems.push(`${id} has no parts, the list of what it is made of`);
  else {
    const key = partsKey(shape['parts']);
    const same = known.parts.get(key);
    if (same !== undefined) problems.push(`${id} has the same parts as ${same}: they are one shape, name the case under its \`covers\``);
    else known.parts.set(key, id);
  }
  if (shape['covers'] !== undefined && !texts(shape['covers'])) problems.push(`${id}.covers is not a list of the cases that share the shape`);
  if (shape['loading'] !== undefined && typeof shape['loading'] !== 'boolean') problems.push(`${id}.loading is not true or false`);
  const widths = shape['widths'];
  if (widths !== undefined && !(Array.isArray(widths) && widths.length === 1 && (widths[0] === 1440 || widths[0] === 390))) problems.push(`${id}.widths is [1440] or [390], and absent when the shape stands at both`);
  const state = shape['state'];
  if (state !== undefined && !plain(state)) problems.push(`${id}.state is not a map of the fields of a screen state`);
  const screen = shape['screen'] ?? recordScreen;
  if (text(screen)) {
    if (!world.screen(screen)) problems.push(`${id} is seen on the screen ${screen}, which the gallery does not have`);
  } else if (!plain(state) || !text((state as Record<string, unknown>)['path'])) problems.push(`${id} names no \`screen\` and no \`state.path\` to see it at`);
  return problems;
}

/** The problems of the record `source` of one thing of `kind`; empty when it is well formed. `hasPictures`: whether a picture stands beside it. */
export function shapeRecordProblems(source: string, kind: ShapeKind, world: ShapeWorld, hasPictures = true): string[] {
  let doc: unknown;
  try { doc = parseYaml(source); } catch (error) { return [`is not YAML: ${error instanceof Error ? error.message : String(error)}`]; }
  if (!plain(doc)) return ['is not a map'];
  const record = doc as Record<string, unknown>;
  if (record['schema'] === SHAPE_SCHEMA) return recordProblems(record, kind, world, hasPictures);
  const problems: string[] = [];
  const extra = Object.keys(record).filter((key) => !RECORD_KEYS.has(key));
  if (extra.length > 0) problems.push(`has unknown keys ${extra.join(', ')}`);
  if (record['schema'] !== 1) problems.push(`needs schema: ${String(SHAPE_SCHEMA)}`);
  if (record['kind'] !== kind) problems.push(`needs kind: ${kind}, the kind of its folder`);
  if (!text(record['title'])) problems.push('needs a title');
  if (!text(record['source']) || !world.exists(record['source'])) problems.push(`needs source, the folder or file that draws it${text(record['source']) ? ` (${record['source']} does not exist)` : ''}`);
  if (record['with'] !== undefined && !texts(record['with'])) problems.push('with is not a list of the folders drawn as parts of it');
  else for (const part of (record['with'] ?? []) as string[]) if (!world.exists(part)) problems.push(`with names ${part}, which does not exist`);
  const shapes = record['shapes'];
  if (!Array.isArray(shapes) || shapes.length === 0) return [...problems, 'needs shapes, one entry per shape'];
  const known = { ids: new Set<string>(), parts: new Map<string, string>() };
  for (const [index, shape] of shapes.entries()) problems.push(...shapeProblems(shape, index, record['screen'], known, world));
  const flags = shapes.map((shape) => (plain(shape) ? (shape as Record<string, unknown>)['loading'] : undefined));
  if ((kind === 'block' || kind === 'page') && !flags.some((flag) => typeof flag === 'boolean')) problems.push('says nowhere whether it loads: `loading: true` on the shape its skeleton borrows, or `loading: false` when it reads nothing');
  return problems;
}

const folders = (dir: string): string[] => {
  try { return fs.readdirSync(dir, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort(); } catch { return []; }
};

/** The block folders of the front end, `fe/apps/<app>/src/components/blocks/<Name>`, repository relative. */
export function blockFolders(repoRoot: string): string[] {
  return folders(path.join(repoRoot, 'fe', 'apps')).flatMap((app) => {
    const base = `fe/apps/${app}/src/components/blocks`;
    return folders(path.join(repoRoot, ...base.split('/'))).map((name) => `${base}/${name}`);
  });
}

/** One record of `gallery/shapes`: its id `<kind>s/<Name>`, its file and the map it holds (null when it is missing or no YAML). */
export interface ShapeRecord { id: string; kind: ShapeKind; file: string; doc: Record<string, unknown> | null }

/** Every record of the gallery, kind by kind. */
export function shapeRecords(repoRoot: string, params: GalleryParams): ShapeRecord[] {
  const base = `${params.dir}/${SHAPES_DIR}`;
  return SHAPE_KINDS.flatMap((kind) => folders(path.join(repoRoot, ...base.split('/'), `${kind}s`)).map((name) => {
    const file = `${base}/${kind}s/${name}/${SHAPE_FILE}`;
    return { id: `${kind}s/${name}`, kind, file, doc: recordOf(readText(repoRoot, file)) };
  }));
}

/** The repository a record is checked against. */
export function shapeWorld(repoRoot: string, params: GalleryParams): ShapeWorld {
  const exists = (rel: string): boolean => !path.isAbsolute(rel) && !rel.split('/').includes('..') && fs.existsSync(path.join(repoRoot, ...rel.split('/')));
  return { exists, screen: (id) => exists(`${params.pages}/${id}`) || exists(`${params.dir}/screens/${id}.state.json`), data: (name) => exists(`${params.dir}/${DATA_DIR}/${name}.json`) };
}

/** The first six of `items` quoted, then how many more. */
const named = (items: readonly string[]): string => `${items.slice(0, 6).map((item) => `"${item}"`).join(', ')}${items.length > 6 ? `, and ${items.length - 6} more` : ''}`;

/** Findings of the gallery by shape; an app with no `gallery/shapes` is outside the rule. */
export function shapeFindings(repoRoot: string, params: GalleryParams) {
  const base = `${params.dir}/${SHAPES_DIR}`;
  const root = path.join(repoRoot, ...base.split('/'));
  const tops = folders(root);
  if (tops.length === 0) return [];
  const world = shapeWorld(repoRoot, params);
  const findings = [];
  const drawn = new Set<string>();
  for (const top of tops) {
    const kind = SHAPE_KINDS.find((one) => `${one}s` === top);
    if (kind === undefined) {
      findings.push(found('HFS_APP_GALLERY_SHAPE_INVALID', `${base}/${top}`, `${base}/${top} is none of ${SHAPE_KINDS.map((one) => `${one}s`).join(', ')}: a shape belongs to a block, a page, a layout or an overlay (contexts/media/shape/what-is.yaml)`));
      continue;
    }
    for (const name of folders(path.join(root, top))) {
      const file = `${base}/${top}/${name}/${SHAPE_FILE}`;
      const source = readText(repoRoot, file);
      const problems = source === null ? ['is missing: a thing is its record beside its pictures'] : shapeRecordProblems(source, kind, world, isPictured(path.join(root, top, name)));
      if (problems.length > 0) findings.push(found('HFS_APP_GALLERY_SHAPE_INVALID', file, `${file} ${problems.slice(0, 6).join('; ')}${problems.length > 6 ? `; and ${problems.length - 6} more` : ''} (contexts/media/shape/what-is.yaml)`));
      if (kind !== 'block' || source === null) continue;
      try {
        const doc = parseYaml(source) as { source?: unknown; with?: unknown } | null;
        for (const folder of [doc?.source, ...(Array.isArray(doc?.with) ? doc.with as unknown[] : [])]) if (text(folder)) drawn.add(folder.trim().replace(/\/+$/u, ''));
      } catch { /* not YAML: reported above */ }
    }
  }
  const byApp = new Map<string, string[]>();
  for (const folder of blockFolders(repoRoot)) {
    if (drawn.has(folder)) continue;
    const parent = folder.slice(0, folder.lastIndexOf('/'));
    byApp.set(parent, [...(byApp.get(parent) ?? []), folder.slice(parent.length + 1)]);
  }
  for (const [parent, names] of byApp) {
    findings.push(found('HFS_APP_GALLERY_SHAPE_MISSING', parent, `${parent}/ has ${names.length} block${names.length === 1 ? '' : 's'} in no record of ${base}/blocks/: ${named(names)}. Write its shape.yaml, or name it under \`with\` of the block it is a part of; a warning in --env local, an error in --env prod (contexts/media/shape/what-is.yaml)`, { local: true }));
  }
  return findings;
}
