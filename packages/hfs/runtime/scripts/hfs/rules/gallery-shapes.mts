// gallery-shapes.mts - R395, the gallery by shape (contexts/media/shape/record.yaml): `gallery/shapes/{blocks,pages,layouts,overlays}/<Name>/shape.yaml` lists what a
// thing is made of in each of its shapes. Loading is the skeleton of a shape and a failed read is a mark on the page: neither is a shape. The findings:
//   HFS_APP_GALLERY_SHAPE_INVALID    a record is not YAML or not its shape, two of its shapes have the same parts, or a path or a sample it names does not exist (an error);
//   HFS_APP_GALLERY_SHAPE_MISSING    a block, page, layout or overlay of the front end that no record names in `source` or `with` (gallery-units.mts), in every environment.
import fs from 'node:fs';
import path from 'node:path';
import { isPlainObject as plain } from '../../../engine/plain-object.mjs';
import { parseYaml } from '../../../engine/yaml.mjs';
import type { GalleryParams } from '../gallery.mjs';
import { DATA_DIR, isPictured, recordOf, recordProblems, SHAPE_FILE, SHAPE_KINDS, SHAPE_SCHEMA, type RecordWorld, type ShapeKind } from '../shape-yaml.mjs';
import { unrecorded } from './gallery-units.mjs';
import { found, readText } from './read.mjs';

export { SHAPE_FILE, SHAPE_KINDS, type ShapeKind };

/** The folder of the shapes inside the gallery folder. */
export const SHAPES_DIR = 'shapes';

const text = (value: unknown): value is string => typeof value === 'string' && value.trim() !== '';

/** The problems of the record `source` of one thing of `kind`; empty when it is well formed. `hasPictures`: whether a picture stands beside it. */
export function shapeRecordProblems(source: string, kind: ShapeKind, world: RecordWorld, hasPictures = true): string[] {
  let doc: unknown;
  try { doc = parseYaml(source); } catch (error) { return [`is not YAML: ${error instanceof Error ? error.message : String(error)}`]; }
  if (!plain(doc)) return ['is not a map'];
  const record = doc as Record<string, unknown>;
  // a record of another number is not judged by these rules: it is written again first
  if (record['schema'] !== SHAPE_SCHEMA) return [`needs schema: ${String(SHAPE_SCHEMA)}`];
  return recordProblems(record, kind, world, hasPictures);
}

const folders = (dir: string): string[] => {
  try { return fs.readdirSync(dir, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort(); } catch { return []; }
};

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
export function shapeWorld(repoRoot: string, params: GalleryParams): RecordWorld {
  const exists = (rel: string): boolean => !path.isAbsolute(rel) && !rel.split('/').includes('..') && fs.existsSync(path.join(repoRoot, ...rel.split('/')));
  return { exists, data: (name) => exists(`${params.dir}/${DATA_DIR}/${name}.json`) };
}

/** The first six of `items` quoted, then how many more. */
const named = (items: readonly string[]): string => `${items.slice(0, 6).map((item) => `"${item}"`).join(', ')}${items.length > 6 ? `, and ${items.length - 6} more` : ''}`;

/** Findings of the gallery by shape. */
export function shapeFindings(repoRoot: string, params: GalleryParams) {
  const base = `${params.dir}/${SHAPES_DIR}`;
  const root = path.join(repoRoot, ...base.split('/'));
  const world = shapeWorld(repoRoot, params);
  const findings = [];
  const drawn = new Set<string>();
  for (const top of folders(root)) {
    const kind = SHAPE_KINDS.find((one) => `${one}s` === top);
    if (kind === undefined) {
      findings.push(found('HFS_APP_GALLERY_SHAPE_INVALID', `${base}/${top}`, `${base}/${top} is none of ${SHAPE_KINDS.map((one) => `${one}s`).join(', ')}: a shape belongs to a block, a page, a layout or an overlay (contexts/media/shape/shelves.yaml)`));
      continue;
    }
    for (const name of folders(path.join(root, top))) {
      const file = `${base}/${top}/${name}/${SHAPE_FILE}`;
      const source = readText(repoRoot, file);
      const problems = source === null ? ['is missing: a thing is its record beside its pictures'] : shapeRecordProblems(source, kind, world, isPictured(path.join(root, top, name)));
      if (problems.length > 0) findings.push(found('HFS_APP_GALLERY_SHAPE_INVALID', file, `${file} ${problems.slice(0, 6).join('; ')}${problems.length > 6 ? `; and ${problems.length - 6} more` : ''} (contexts/media/shape/gate.yaml)`));
      const doc = recordOf(source);
      for (const one of [doc?.['source'], ...(Array.isArray(doc?.['with']) ? doc['with'] as unknown[] : [])]) if (text(one)) drawn.add(one.trim().replace(/\/+$/u, ''));
    }
  }
  const byPlace = new Map<string, string[]>();
  for (const unit of unrecorded(repoRoot, drawn)) {
    const place = /^fe\/apps\/[^/]+\/src\/(?:app|[^/]+\/[^/]+)/u.exec(unit)?.[0] ?? unit;
    byPlace.set(place, [...(byPlace.get(place) ?? []), unit.slice(place.length + 1)]);
  }
  for (const [place, names] of byPlace) {
    findings.push(found('HFS_APP_GALLERY_SHAPE_MISSING', place, `${place}/ has ${String(names.length)} in no record of ${base}: ${named(names)}. Write the shape.yaml of each on its shelf, ${SHAPE_KINDS.map((one) => `${one}s/`).join(', ')}, naming it in \`source\`, or name it under \`with\` of the thing it is a part of (contexts/media/shape/what-is-recorded.yaml, contexts/media/shape/record.yaml)`));
  }
  return findings;
}
