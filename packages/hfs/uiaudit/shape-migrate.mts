// shape-migrate.mts - `starci shape migrate` (contexts/project/gallery.md PROJECT-GALLERY-12): the screens of `gallery/pages` and the schema 1 records of `gallery/shapes` become schema 2
// records, and the samples of `gallery/screens` and `gallery/fixtures` move to `gallery/data`. Nothing a record cannot say is dropped in silence: a screen no record is seen on stays where it
// is and is listed, and what a program cannot decide is listed to settle by hand. A skeleton and a failed read are no shapes, so their screens go when the screen they belong to is seen.
import fs from 'node:fs';
import path from 'node:path';
import { isPlainObject as plain } from '../runtime/engine/plain-object.mjs';
import { stringifyYaml } from '../runtime/engine/yaml.mjs';
import type { GalleryParams } from '../runtime/scripts/hfs/gallery.mjs';
import { galleryScreens } from '../runtime/scripts/hfs/rules/gallery.mjs';
import { shapeRecords, shapeWorld } from '../runtime/scripts/hfs/rules/gallery-shapes.mjs';
import { SCREEN_FILE } from '../runtime/scripts/hfs/screen-yaml.mjs';
import { DATA_DIR, recordOf, recordProblems, SHAPE_SCHEMA } from '../runtime/scripts/hfs/shape-yaml.mjs';

type Doc = Record<string, unknown>;
export interface Migration {
  /** The records as they are written, by path. */
  records: { file: string; doc: Doc }[];
  /** The samples written new: a shape's own answers laid over the ones of its screen. */
  samples: { file: string; value: Doc }[];
  moves: { from: string; to: string }[];
  /** Files and screen folders that go. */
  removals: string[];
  /** Screens no record is seen on. */
  left: string[];
  byHand: string[];
}

const read = (repoRoot: string, rel: string): string | null => { try { return fs.readFileSync(path.join(repoRoot, ...rel.split('/')), 'utf8'); } catch { return null; } };
const text = (value: unknown): string | null => (typeof value === 'string' && value.trim() !== '' ? value.trim() : null);
const strings = (value: unknown): string[] => (Array.isArray(value) ? value.map(text).filter((one): one is string => one !== null) : []);
const maps = (value: unknown): Doc[] => (Array.isArray(value) ? (value as unknown[]).filter(plain) : []);

/** The files under a folder, relative to it. */
function filesUnder(dir: string, at = ''): string[] {
  let entries: fs.Dirent[];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return []; }
  return entries.sort((a, b) => a.name.localeCompare(b.name)).flatMap((entry) => (entry.isDirectory() ? filesUnder(path.join(dir, entry.name), `${at}${entry.name}/`) : [`${at}${entry.name}`]));
}

/** A kebab-case id of a phrase, at most five words, unlike the ones taken. */
export function idOf(phrase: string, taken: ReadonlySet<string>): string {
  const words = phrase.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/gu, 'd').replace(/Đ/gu, 'D').toLowerCase().split(/[^a-z0-9]+/u).filter((word) => word !== '');
  const base = words.slice(0, 5).join('-') || 'part';
  let id = base;
  for (let n = 2; taken.has(id); n += 1) id = `${base}-${String(n)}`;
  return id;
}

const kebab = (name: string): string => name.replace(/([a-z0-9])([A-Z])/gu, '$1-$2').replace(/([A-Z])([A-Z][a-z])/gu, '$1-$2').toLowerCase().replace(/[^a-z0-9]+/gu, '-').replace(/^-|-$/gu, '');

/** A shape's own answers over the ones of the screen it was seen on, as the shooter laid them: mocks, patches and params by key, the rest whole. The address is the record's `at`. */
function laidOver(base: Doc, own: Doc): Doc {
  const value: Doc = { ...base, ...own };
  for (const key of ['mock', 'patch', 'params']) if (plain(base[key]) && plain(own[key])) value[key] = { ...base[key], ...own[key] };
  delete value['path'];
  return value;
}

/** The sections of a screen as the parts of a page: the same words, each with its place. */
function partsOfScreen(screen: Doc | null): [string, Doc][] {
  return maps(screen?.['sections']).flatMap((section): [string, Doc][] => {
    const id = text(section['id']);
    if (id === null) return [];
    const kept = Object.fromEntries((['title', 'shows', 'why', 'place', 'answer', 'to', 'urgent', 'was', 'actions'] as const)
      .filter((key) => section[key] !== undefined && section[key] !== null && !(Array.isArray(section[key]) && (section[key] as unknown[]).length === 0) && section[key] !== '')
      .map((key) => [key, section[key]]));
    return [[id, kept]];
  });
}

/** The plan: what is written, moved and removed, and what is left to a person. */
export function planMigration(repoRoot: string, params: GalleryParams): Migration {
  const plan: Migration = { records: [], samples: [], moves: [], removals: [], left: [], byHand: [] };
  const screensDir = `${params.dir}/screens`;
  const fixturesDir = `${params.dir}/fixtures`;
  const screens = new Map(galleryScreens(repoRoot, params).screens.map(({ area, screen }) => [`${area}/${screen}`, recordOf(read(repoRoot, `${params.pages}/${area}/${screen}/${SCREEN_FILE}`))]));
  const samples = new Map(filesUnder(path.join(repoRoot, ...screensDir.split('/'))).filter((file) => file.endsWith('.state.json')).map((file) => [file.replace(/\.state\.json$/u, ''), `${screensDir}/${file}`]));
  const sampleOf = (screen: string): Doc => { try { return JSON.parse(read(repoRoot, samples.get(screen) ?? '') ?? '{}') as Doc; } catch { return {}; } };
  const atOf = (screen: string): string | null => text(sampleOf(screen)['path']) ?? text(screens.get(screen)?.['route']);
  const seen = new Set<string>();

  for (const { id, kind, file, doc } of shapeRecords(repoRoot, params)) {
    if (doc === null) { plan.byHand.push(`${file} is not YAML`); continue; }
    if (doc['schema'] === SHAPE_SCHEMA) continue;
    const main = text(doc['screen']);
    const old = maps(doc['shapes']);
    const used = [main, ...old.map((shape) => text(shape['screen']))].filter((one): one is string => one !== null);
    for (const screen of used) seen.add(screen);
    const own = main === null ? null : (screens.get(main) ?? null);
    const parts: Record<string, Doc> = {};
    const shapes: Record<string, Doc> = {};
    // the parts of a page are the regions of the screens it is seen on, which already say their place
    if (kind === 'page') for (const screen of used) for (const [part, value] of partsOfScreen(screens.get(screen) ?? null)) if (!(part in parts)) parts[part] = value;
    const byText = new Map<string, string>();
    const mainAt = main === null ? null : kind === 'page' ? (text(own?.['route']) ?? atOf(main)) : atOf(main);
    for (const shape of old) {
      const shapeId = text(shape['id']);
      if (shapeId === null) continue;
      const screen = text(shape['screen']) ?? main;
      let has = kind === 'page' && screen !== null ? partsOfScreen(screens.get(screen) ?? null).filter(([, part]) => !['omitted', 'page'].includes(String(part['place']))).map(([part]) => part) : [];
      if (has.length === 0 || kind !== 'page') {
        has = strings(shape['parts']).map((phrase) => {
          const known = byText.get(phrase.toLowerCase());
          if (known !== undefined) return known;
          const part = idOf(phrase, new Set(Object.keys(parts)));
          byText.set(phrase.toLowerCase(), part);
          parts[part] = { title: phrase };
          return part;
        });
      } else plan.byHand.push(`${file} shapes.${shapeId}.has is every region of ${String(screen)}: keep the ones it is made of. It was: ${strings(shape['parts']).join('; ')}`);
      const state = plain(shape['state']) ? shape['state'] : null;
      const at = text(state?.['path']) ?? (text(shape['screen']) === null ? null : atOf(text(shape['screen']) as string));
      let sample = text(shape['screen']) === null ? undefined : samples.has(text(shape['screen']) as string) ? text(shape['screen']) : null;
      if (state !== null) {
        const area = (screen ?? used[0] ?? 'app').split('/')[0] as string;
        sample = `${area}/${kebab(`${id.split('/')[1] as string}-${shapeId}`)}`;
        if (samples.has(sample) || plan.samples.some((one) => one.file.endsWith(`/${String(sample)}.json`))) sample = `${sample}-shape`;
        plan.samples.push({ file: `${params.dir}/${DATA_DIR}/${sample}.json`, value: laidOver(screen === null ? {} : sampleOf(screen), state) });
      }
      shapes[shapeId] = {
        title: shape['title'],
        has: [...new Set(has)],
        ...(shape['covers'] === undefined ? {} : { covers: shape['covers'] }),
        ...(shape['loading'] === undefined ? {} : { loading: shape['loading'] }),
        ...(shape['widths'] === undefined ? {} : { widths: shape['widths'] }),
        ...(at === null || at === mainAt ? {} : { at }),
        ...(sample === undefined ? {} : { data: sample }),
        ...(shape['select'] === undefined ? {} : { select: shape['select'] }),
      };
    }
    const first = used[0];
    const app = text(own?.['app']);
    const next: Doc = {
      schema: SHAPE_SCHEMA,
      kind,
      title: doc['title'],
      area: first === undefined ? 'app' : (first.split('/')[0] as string),
      source: doc['source'],
      ...(doc['with'] === undefined ? {} : { with: doc['with'] }),
      ...(doc['component'] === undefined ? {} : { component: doc['component'] }),
      ...(doc['select'] === undefined ? {} : { select: doc['select'] }),
      ...(app === null ? {} : { app }),
      ...(mainAt === null ? {} : { at: mainAt }),
      ...(main !== null && samples.has(main) ? { data: main } : {}),
      ...(kind === 'page' && own !== null ? Object.fromEntries((['questions', 'workspace', 'form'] as const).filter((key) => own[key] !== undefined).map((key) => [key, own[key]])) : {}),
      parts,
      shapes,
      considered: kind === 'page' ? maps(own?.['considered']).filter((one) => text(one['option']) !== null && text(one['why']) !== null && typeof one['chosen'] === 'boolean' && !String(one['option']).startsWith('Close the audit cycle')) : [],
      review: null,
    };
    plan.records.push({ file, doc: next });
    const world = shapeWorld(repoRoot, params);
    const problems = recordProblems(next, kind, { ...world, data: (name) => samples.has(name) || plan.samples.some((one) => one.file === `${params.dir}/${DATA_DIR}/${name}.json`) || world.data(name) });
    for (const problem of problems) plan.byHand.push(`${id} ${problem}`);
  }

  // a skeleton or a failed read goes with the screen it belongs to
  const belongs = (id: string): boolean => {
    const bare = id.replace(/-(?:loading|error|failed|offline)$/u, '');
    return bare !== id && (seen.has(bare) || [...seen].some((one) => one.startsWith(`${bare}-`)));
  };
  const gone = new Set([...screens.keys()].filter((id) => seen.has(id) || belongs(id)));
  plan.left = [...screens.keys()].filter((id) => !gone.has(id));
  plan.removals = [...gone].map((id) => `${params.pages}/${id}`);
  const hasRecords = plan.records.length > 0;
  for (const [id, file] of samples) {
    if (seen.has(id)) plan.moves.push({ from: file, to: `${params.dir}/${DATA_DIR}/${id}.json` });
    else if (belongs(id) || (!screens.has(id) && hasRecords)) plan.removals.push(file);
  }
  // the fixtures are read from either place, so they move once no screen is left to read the old one
  if (hasRecords && plan.left.length === 0) for (const file of filesUnder(path.join(repoRoot, ...fixturesDir.split('/')))) plan.moves.push({ from: `${fixturesDir}/${file}`, to: `${params.dir}/${DATA_DIR}/fixtures/${file}` });
  if (hasRecords && read(repoRoot, `${params.dir}/flows.json`) !== null) plan.byHand.push(`${params.dir}/flows.json names screens: name the pages instead (pages/<Name>)`);
  return plan;
}

/** Writes the plan into the work tree. */
export function applyMigration(repoRoot: string, plan: Migration): void {
  const at = (rel: string): string => path.join(repoRoot, ...rel.split('/'));
  for (const { file, doc } of plan.records) fs.writeFileSync(at(file), stringifyYaml(doc));
  for (const { file, value } of plan.samples) {
    fs.mkdirSync(path.dirname(at(file)), { recursive: true });
    fs.writeFileSync(at(file), `${JSON.stringify(value, null, 2)}\n`);
  }
  for (const { from, to } of plan.moves) {
    fs.mkdirSync(path.dirname(at(to)), { recursive: true });
    fs.renameSync(at(from), at(to));
  }
  for (const rel of plan.removals) fs.rmSync(at(rel), { recursive: true, force: true });
}
