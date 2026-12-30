// gallery-shapes.mts - `app-gallery-missing`, the gallery by shape (contexts/media/shape/record.yaml): `shape.yaml`, beside a component of `fe/apps/<app>/src` or `fe/packages/<pkg>`, lists what
// the component is made of in each of its shapes, and `shape.json` beside it holds their data. Loading is the skeleton of a shape and a failed read is a mark on the page: neither
// is a shape. The findings:
//   HFS_APP_GALLERY_SHAPE_INVALID    a record or its data is not of its form, two shapes have the same parts, a path or shared data it names does not exist, its data lacks a
//                                    shape or has a key that is none, or a shared file is named by nothing (an error);
//   HFS_APP_GALLERY_SHAPE_MISSING    a block, page, layout or overlay of the front end that no record names, by standing in its folder or under `with` (gallery-units.mts).
import fs from 'node:fs';
import path from 'node:path';
import type { GalleryParams } from '../gallery.mjs';
import { answersProblems, DATA_FILE, dataProblems, namesUnwritten, recordOf, recordTextProblems, SHAPE_FILE, SHAPE_KINDS, sharedNames, shapeThings, type RecordWorld, type ShapeKind } from '../shape-yaml.mjs';
import { unrecorded } from './gallery-units.mjs';
import { found, readText } from './read.mjs';

export { DATA_FILE, SHAPE_FILE, SHAPE_KINDS, type ShapeKind };

/** The folder of the data several components use, inside the folder of the gallery site. */
export const SHARED_DIR = 'shared';
/** Folders that hold no record of the app. */
const SKIPPED: ReadonlySet<string> = new Set(['node_modules', 'dist', 'out', 'coverage']);
const CODE = /\.tsx?$/u;

/**
 * One folder that holds a record or its data. `id` is the folder under `fe/`, which names it everywhere; `app` the app of `fe/apps` it belongs to, null for a package; `doc` the
 * map its record holds (null when it is missing or no YAML); `planned` a record written before its code, which nobody can look at yet.
 */
export interface ShapeRecord { id: string; folder: string; file: string; kind: ShapeKind; app: string | null; doc: Record<string, unknown> | null; planned: boolean }

const entriesOf = (dir: string): fs.Dirent[] => {
  try { return fs.readdirSync(dir, { withFileTypes: true }); } catch { return []; }
};

/** The folders under `dir` of the repository that hold a record or its data, and whether each holds code. */
function recordFolders(repoRoot: string, dir: string): { folder: string; names: Set<string>; code: boolean }[] {
  const entries = entriesOf(path.join(repoRoot, ...dir.split('/')));
  const below = entries.filter((entry) => entry.isDirectory() && !SKIPPED.has(entry.name) && !entry.name.startsWith('.')).flatMap((entry) => recordFolders(repoRoot, `${dir}/${entry.name}`));
  const names = new Set(entries.filter((entry) => entry.isFile()).map((entry) => entry.name));
  if (!names.has(SHAPE_FILE) && !names.has(DATA_FILE)) return below;
  return [{ folder: dir, names, code: [...names].some((name) => CODE.test(name)) }, ...below];
}

/** The kind a folder says of what stands in it (contexts/media/shape/shelves.yaml). */
export function kindOfFolder(folder: string, names: ReadonlySet<string>): ShapeKind {
  const tier = /\/features\/(pages|layouts|overlays)(?:\/|$)/u.exec(folder)?.[1];
  if (tier !== undefined) return tier.slice(0, -1) as ShapeKind;
  if (!/^fe\/apps\/[^/]+\/src\/app(?:\/|$)/u.test(folder)) return 'block';
  return !names.has('page.tsx') && names.has('layout.tsx') ? 'layout' : 'page';
}

/** The repository a record is checked against. */
export function shapeWorld(repoRoot: string, params: GalleryParams): RecordWorld {
  const exists = (rel: string): boolean => !path.isAbsolute(rel) && !rel.split('/').includes('..') && fs.existsSync(path.join(repoRoot, ...rel.split('/')));
  const shared = (name: string): { value: unknown } | null => {
    const source = readText(repoRoot, `${params.site}/${SHARED_DIR}/${name}.json`);
    if (source === null) return null;
    try { return { value: JSON.parse(source) as unknown }; } catch { return null; }
  };
  return { exists, shared };
}

/** Every folder of the front end that holds a record or its data, in order of its path. */
export function shapeRecords(repoRoot: string, params: GalleryParams): ShapeRecord[] {
  const world = shapeWorld(repoRoot, params);
  const roots = [...entriesOf(path.join(repoRoot, 'fe', 'apps')).filter((entry) => entry.isDirectory()).map((entry) => `fe/apps/${entry.name}/src`), 'fe/packages'];
  return roots.flatMap((root) => recordFolders(repoRoot, root)).sort((a, b) => a.folder.localeCompare(b.folder, 'en')).map(({ folder, names, code }) => {
    const file = `${folder}/${SHAPE_FILE}`;
    const doc = recordOf(readText(repoRoot, file));
    const planned = doc !== null && doc['review'] === null && (!code || namesUnwritten(doc, world));
    return { id: folder.slice('fe/'.length), folder, file, kind: kindOfFolder(folder, names), app: /^fe\/apps\/([^/]+)\//u.exec(folder)?.[1] ?? null, doc, planned };
  });
}

/** What a record names as drawn: its folder, the route files it stands beside and what it lists under `with`. */
function namedBy({ folder, kind, doc }: ShapeRecord, exists: (rel: string) => boolean): string[] {
  const things = doc === null ? [] : shapeThings(doc, kind);
  const kinds = new Set(things.map((thing) => thing.kind));
  const [page, layout] = [`${folder}/page.tsx`, `${folder}/layout.tsx`];
  // in a folder whose page and layout both draw, the record names each by drawing it (contexts/media/shape/shelves.yaml)
  const routes = [page, layout].filter(exists);
  const drawn = routes.length < 2 ? routes : [...(kinds.has('layout') ? [layout] : []), ...([...kinds].some((one) => one !== 'layout') ? [page] : [])];
  const listed = things.flatMap(({ value }) => (Array.isArray(value['with']) ? value['with'] as unknown[] : []));
  return [folder, ...drawn, ...listed.filter((one): one is string => typeof one === 'string' && one.trim() !== '').map((one) => one.trim().replace(/\/+$/u, ''))];
}

/** The first six of `items` quoted, then how many more. */
const named = (items: readonly string[]): string => `${items.slice(0, 6).map((item) => `"${item}"`).join(', ')}${items.length > 6 ? `, and ${items.length - 6} more` : ''}`;

const invalid = (file: string, problems: readonly string[]) => found('HFS_APP_GALLERY_SHAPE_INVALID', file, `${file} ${problems.slice(0, 6).join('; ')}${problems.length > 6 ? `; and ${problems.length - 6} more` : ''} (contexts/media/shape/gate.yaml)`);

/** Every file under `dir`, by its path inside it. */
const filesUnder = (dir: string, inside = ''): string[] => entriesOf(path.join(dir, inside)).flatMap((entry) => {
  const at = inside === '' ? entry.name : `${inside}/${entry.name}`;
  return entry.isDirectory() ? filesUnder(dir, at) : [at];
}).sort();

/** The default answers of the app, laid under every sample: the one file of `shared/` that nothing has to name. */
const ANSWERS_FILE = 'answers.json';

/** The findings of the default answers, when the app has them. */
function answers(repoRoot: string, params: GalleryParams) {
  const file = `${params.site}/${SHARED_DIR}/${ANSWERS_FILE}`;
  const source = readText(repoRoot, file);
  const problems = source === null ? [] : answersProblems(source, shapeWorld(repoRoot, params));
  return problems.length > 0 ? [invalid(file, problems)] : [];
}

/**
 * The files of `shared/` nothing names: a JSON file is named by `$shared` with its path, any other file (a film a sample answers with) by its file name, in the data of a
 * record or in another shared file.
 */
function deadShared(repoRoot: string, params: GalleryParams, data: readonly string[]) {
  const base = `${params.site}/${SHARED_DIR}`;
  const files = filesUnder(path.join(repoRoot, ...base.split('/')));
  const texts = [...data.map((source) => ({ file: '', source })), ...files.filter((file) => file.endsWith('.json')).map((file) => ({ file, source: readText(repoRoot, `${base}/${file}`) ?? '' }))];
  const taken = texts.map(({ file, source }) => {
    try { return { file, names: sharedNames(JSON.parse(source)) }; } catch { return { file, names: [] }; }
  });
  return files.filter((file) => file !== ANSWERS_FILE && (file.endsWith('.json')
    ? !taken.some((one) => one.file !== file && one.names.includes(file.slice(0, -'.json'.length)))
    : !texts.some((one) => one.source.includes(path.posix.basename(file)))))
    .map((file) => invalid(`${base}/${file}`, ['is named by no shape.json and no other shared file: dead data is removed']));
}

/** Findings of the gallery by shape. */
export function shapeFindings(repoRoot: string, params: GalleryParams) {
  const world = shapeWorld(repoRoot, params);
  const findings = [];
  const drawn = new Set<string>();
  const written: string[] = [];
  for (const record of shapeRecords(repoRoot, params)) {
    const { folder, file, kind, doc, planned } = record;
    const source = readText(repoRoot, file);
    const problems = source === null ? [`is missing: ${DATA_FILE} is the data of the record beside it`] : recordTextProblems(source, kind, world, planned);
    if (problems.length > 0) findings.push(invalid(file, problems));
    const data = readText(repoRoot, `${folder}/${DATA_FILE}`);
    const lacks = data === null || doc === null ? [] : dataProblems(data, doc, world);
    if (lacks.length > 0) findings.push(invalid(`${folder}/${DATA_FILE}`, lacks));
    if (data !== null) written.push(data);
    for (const one of namedBy(record, world.exists)) drawn.add(one);
  }
  const byPlace = new Map<string, string[]>();
  for (const unit of unrecorded(repoRoot, drawn)) {
    const place = /^fe\/apps\/[^/]+\/src\/(?:app|[^/]+\/[^/]+)/u.exec(unit)?.[0] ?? unit;
    byPlace.set(place, [...(byPlace.get(place) ?? []), unit.slice(place.length + 1)]);
  }
  findings.push(...answers(repoRoot, params), ...deadShared(repoRoot, params, written));
  for (const [place, names] of byPlace) {
    findings.push(found('HFS_APP_GALLERY_SHAPE_MISSING', place, `${place}/ has ${String(names.length)} in no record: ${named(names)}. Write the ${SHAPE_FILE} of each beside its code, or name it under \`with\` of the thing it is a part of (contexts/media/shape/what-is-recorded.yaml, contexts/media/shape/record.yaml)`));
  }
  return findings;
}
