// shape-yaml.mts - the one record of the gallery (contexts/app/brand.md): `shape.yaml`, beside a component in `fe/`, holds what the component is made of (`parts`, each
// written once), its shapes (which parts each one `has`), the options weighed (`considered`), what its folder draws besides (`views`) and the one look (`review`); `shape.json`
// beside it holds the data the shapes are drawn from. The form of the record is its schema file (shape-form.mts). Pure functions: what a schema cannot say, and the
// parts a new version lost. What a review found never refuses anything.
import { isPlainObject as plain } from '../../../engine/plain-object.mjs';
import { parseYaml } from '../../../engine/yaml.mjs';
import { dataFormProblems, formProblems, withLine } from './shape-form.mjs';

export const SHAPE_FILE = 'shape.yaml';
export const DATA_FILE = 'shape.json';
export const SHAPE_KINDS = Object.freeze(['block', 'page', 'layout', 'overlay'] as const);
export type ShapeKind = (typeof SHAPE_KINDS)[number];

/** The most `open` parts one shape of a thing holds, unless it states a `workspace` (the budget of an open page). */
export const MAX_OPEN = 4;
/**
 * An exact instant with its zone: ISO `2026-11-21T03:20:37.425Z`, or the form another tool writes back (PyYAML loads an unquoted timestamp as a datetime and dumps it as
 * `2026-11-21 03:20:37.425000+00:00`: a space for the T, microseconds, an offset for Z). A time with no zone names no instant and is refused.
 */
const INSTANT = /^(?<date>\d{4}-\d{2}-\d{2})[T ](?<time>\d{2}:\d{2}(?::\d{2}(?:\.(?<fraction>\d+))?)?)(?<zone>Z|[+-]\d{2}:\d{2})$/u;

/** The ISO `…T…Z` form of a timestamp INSTANT reads, or null when it is no instant with its zone. Digits below the millisecond are dropped. */
export function isoInstant(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const groups = INSTANT.exec(value)?.groups;
  if (groups === undefined) return null;
  const fraction = groups['fraction'];
  const time = fraction === undefined ? groups['time'] ?? '' : (groups['time'] ?? '').replace(/\.\d+$/u, `.${fraction.slice(0, 3).padEnd(3, '0')}`);
  const date = new Date(`${groups['date'] ?? ''}T${time}${groups['zone'] ?? ''}`);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

const NO_SHAPE = /(?:^|-)(?:loading|skeleton|error|failed|offline|not-found)$/u;
const text = (value: unknown): value is string => typeof value === 'string' && value.trim() !== '';
const texts = (value: unknown): value is string[] => Array.isArray(value) && value.length > 0 && value.every(text);
const mapOf = (value: unknown): Record<string, unknown> => (plain(value) ? value as Record<string, unknown> : {});

/** What a record is checked against: whether a repository path exists, and what a shared data file of the gallery holds (null when there is none). */
export interface RecordWorld {
  exists: (rel: string) => boolean;
  shared: (name: string) => { value: unknown } | null;
}

/** `law` is absent when no rule covers the fault: it is a finding all the same. `fix` is for people, and nothing here reads it. */
export interface Finding {
  shape: string; says: string; fix?: string; law?: string;
  /** Where it is mended; left out, on the page. */
  root?: 'page' | 'grammar' | 'law' | 'sample'; verdict: 'open' | 'fixed' | 'kept'; why?: string;
}
/** The one look at a record: who looked, when, at which shapes, what was found (null until written) and a question for the owner. */
export interface Review { by: string; at: string; seen: string[]; findings: Finding[] | null; ask?: string }

/** One thing a record draws: its own (`view` null) or a view of it. */
export interface ShapeThing { view: string | null; kind: ShapeKind; value: Record<string, unknown>; /** `views.<name>.` before the path of a view, empty for the top. */ prefix: string }

/** What a record draws, the top first; a view is of the kind of its folder unless it says another. */
export function shapeThings(doc: Readonly<Record<string, unknown>>, folder: ShapeKind): ShapeThing[] {
  const kindOf = (value: Record<string, unknown>): ShapeKind => (SHAPE_KINDS as readonly unknown[]).includes(value['kind']) ? value['kind'] as ShapeKind : folder;
  return [
    { view: null, kind: kindOf(doc), value: doc as Record<string, unknown>, prefix: '' },
    ...Object.entries(mapOf(doc['views'])).map(([view, value]) => ({ view, kind: kindOf(mapOf(value)), value: mapOf(value), prefix: `views.${view}.` })),
  ];
}

/** Every shape of a record by its address in the file, `<shape>` or `<view>/<shape>`. */
export function shapeAddresses(doc: Readonly<Record<string, unknown>>): string[] {
  return shapeThings(doc, 'block').flatMap(({ view, value }) => Object.keys(mapOf(value['shapes'])).map((shape) => (view === null ? shape : `${view}/${shape}`)));
}

/** What draws a part; a part that is omitted or moved to another page is not drawn here. */
function componentProblems(at: string, part: Record<string, unknown>): string[] {
  if (part['place'] === 'omitted' || part['place'] === 'page') return [];
  if (Array.isArray(part['component'])) return [`${at}.component is a list: write one name, the piece that carries its decision (contexts/app/brand.md)`];
  return text(part['component']) ? [] : [`${at} has no component: write the one Grammar component that draws it, such as Select; of several pieces, the one that carries its decision (contexts/app/brand.md)`];
}

/** The problems of one part the schema cannot say; a page says where each part stands and why. */
function partProblems(at: string, value: Record<string, unknown>, kind: ShapeKind): string[] {
  const problems = componentProblems(at, value);
  const place = value['place'];
  if (kind === 'page' && place === undefined) problems.push(`${at} has no place: a page says where each part stands`);
  if (kind === 'page' && !text(value['why'])) problems.push(`${at} has no why: say why it stands there`);
  if ((place === 'setting' || place === 'accordion') && !text(value['answer'])) problems.push(`${at}.answer is missing: a closed ${place} shows its value`);
  if (place === 'page' && !text(value['to'])) problems.push(`${at}.to is missing: name the page that holds it now`);
  if (value['urgent'] === true && text(place) && place !== 'open') problems.push(`${at} is urgent and its place is ${place}: what waits on the reader is open`);
  if (place === 'omitted' && value['actions'] !== undefined) problems.push(`${at} is omitted and still has actions: move each to the part that holds it now`);
  return problems;
}

/** The problems of the shapes of one thing, against the parts they are made of. */
function shapesProblems({ value: thing, prefix }: ShapeThing, at: unknown): string[] {
  const problems: string[] = [];
  const parts = mapOf(thing['parts']);
  const made = new Map<string, string>();
  const used = new Set<string>();
  const placeOf = (part: string): unknown => mapOf(parts[part])['place'];
  for (const [id, held] of Object.entries(mapOf(thing['shapes']))) {
    const here = `${prefix}shapes.${id}`;
    const value = mapOf(held);
    if (NO_SHAPE.test(id)) problems.push(`${here}: loading and a failed read are no shapes; the skeleton is \`loading: true\` on the shape it borrows`);
    if (value['at'] === undefined && at === undefined) problems.push(`${here} has no \`at\`, and the record has none: say the address it is seen at`);
    const has = value['has'];
    if (!texts(has)) continue;
    const unknown = has.filter((part) => !(part in parts));
    if (unknown.length > 0) problems.push(`${here}.has names ${unknown.join(', ')}, which \`parts\` does not have`);
    const twice = has.filter((part, index) => has.indexOf(part) !== index);
    if (twice.length > 0) problems.push(`${here}.has names ${twice.join(', ')} twice`);
    for (const part of has) used.add(part);
    const gone = has.filter((part) => placeOf(part) === 'omitted');
    if (gone.length > 0) problems.push(`${here}.has names ${gone.join(', ')}, which is omitted: no shape is made of it`);
    const key = [...has].sort().join('|');
    const same = made.get(key);
    if (same !== undefined) problems.push(`${here} has the same parts as ${same}: they are one shape, name the case under its \`covers\``);
    else made.set(key, id);
    const open = has.filter((part) => placeOf(part) === 'open');
    if (open.length > MAX_OPEN && !text(thing['workspace'])) problems.push(`${here} has ${String(open.length)} open parts (${open.join(', ')}), at most ${String(MAX_OPEN)}: fold, move or omit the others, or write workspace: <reason>`);
  }
  const unused = Object.keys(parts).filter((id) => !used.has(id) && !['omitted', 'page'].includes(String(placeOf(id))));
  if (unused.length > 0) problems.push(`${prefix}parts ${unused.join(', ')} are in no shape: name them under \`has\`, or drop them`);
  return problems;
}

/** The problems of one thing of a record: its kind, its parts and its shapes. */
function thingProblems(thing: ShapeThing, doc: Readonly<Record<string, unknown>>, folder: ShapeKind): string[] {
  const { value, kind, prefix, view } = thing;
  const problems: string[] = [];
  if (value['kind'] === folder) problems.push(`${prefix}kind is ${folder}, which its folder says: write kind only for another (contexts/app/brand.md)`);
  const at = value['at'] ?? doc['at'];
  if (view === null && kind === 'page' && at === undefined) problems.push('needs at, the route of the page');
  for (const [id, part] of Object.entries(mapOf(value['parts']))) problems.push(...partProblems(`${prefix}parts.${id}`, mapOf(part), kind));
  problems.push(...shapesProblems(thing, at));
  const flags = Object.values(mapOf(value['shapes'])).map((shape) => mapOf(shape)['loading']);
  if ((kind === 'block' || kind === 'page') && flags.length > 0 && !flags.some((flag) => typeof flag === 'boolean')) problems.push(`${prefix}shapes says nowhere whether it loads: \`loading: true\` on the shape its skeleton borrows, or \`loading: false\` when it reads nothing`);
  return problems;
}

/** The problems of the review the schema cannot say; empty for `null` (nobody has looked yet). */
function reviewProblems(doc: Readonly<Record<string, unknown>>): string[] {
  const review = doc['review'];
  if (!plain(review)) return [];
  const problems: string[] = [];
  const held = review as Record<string, unknown>;
  if (text(held['at']) && isoInstant(held['at']) === null) problems.push('review.at is not an ISO timestamp with its zone');
  const shapes = new Set(shapeAddresses(doc));
  for (const [row, finding] of (Array.isArray(held['findings']) ? held['findings'] : []).map(mapOf).entries()) {
    const here = `review.findings[${String(row)}]`;
    // a closed finding may name a shape its mend took away
    if (finding['verdict'] === 'open' && text(finding['shape']) && !shapes.has(finding['shape'])) problems.push(`${here}.shape is ${finding['shape']}, which the record does not have`);
    if (finding['verdict'] === 'kept' && !text(finding['why'])) problems.push(`${here} is kept with no why: say why it stays`);
  }
  return problems;
}

/** Whether nobody has looked and a component it names under `with` is not written yet: a record written before its code. */
export function namesUnwritten(doc: Readonly<Record<string, unknown>>, world: RecordWorld): boolean {
  return doc['review'] === null && shapeThings(doc, 'block').some(({ value }) => texts(value['with']) && value['with'].some((one) => !world.exists(one)));
}

/** The problems of a record in a folder of `kind`; empty when it is well formed. A record that is planned may name code that is not there yet. */
export function recordProblems(doc: Record<string, unknown>, kind: ShapeKind, world: RecordWorld, planned = false): string[] {
  const things = shapeThings(doc, kind);
  const missing = planned || namesUnwritten(doc, world) ? [] : things.flatMap(({ value, prefix }) => (texts(value['with']) ? value['with'] : [])
    .filter((one) => !world.exists(one)).map((one) => `${prefix}with names ${one}, which does not exist`));
  return [...formProblems(doc), ...things.flatMap((thing) => thingProblems(thing, doc, kind)), ...missing, ...reviewProblems(doc)];
}

/** The name a value takes with `{ "$shared": "<name>" }`, or undefined when it takes none. */
const takenName = (value: unknown): unknown => (plain(value) && Object.keys(value as object).length === 1 ? (value as Record<string, unknown>)['$shared'] : undefined);

/** Every shared name a value takes, however deep. */
export function sharedNames(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(sharedNames);
  if (!plain(value)) return [];
  return Object.entries(value as Record<string, unknown>).flatMap(([key, held]) => (key === '$shared' && typeof held === 'string' ? [held] : sharedNames(held)));
}

const SHARED_NAME = /^[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*$/u;
/** A value that takes a file the gallery does not have: left out of what is judged, for the missing file is already told. */
const GONE = Symbol('gone');

/** `value` with every shared file it takes in its place. */
function taken(value: unknown, world: RecordWorld, missing: Set<string>, seen: ReadonlySet<string>): unknown {
  const name = takenName(value);
  if (name !== undefined) {
    const held = typeof name === 'string' && SHARED_NAME.test(name) && !seen.has(name) ? world.shared(name) : null;
    if (held === null) { missing.add(JSON.stringify(name)); return GONE; }
    return taken(held.value, world, missing, new Set([...seen, name as string]));
  }
  if (Array.isArray(value)) return value.map((item) => taken(item, world, missing, seen)).filter((item) => item !== GONE);
  if (!plain(value)) return value;
  return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([key, held]) => [key, taken(held, world, missing, seen)]).filter(([, held]) => held !== GONE));
}

/** A read named by a path, whose path does not compile. */
const badPath = (read: string): boolean => {
  const path = /^(?:[A-Z]+ )?(\/.*)$/u.exec(read)?.[1];
  if (path === undefined) return false;
  try { new RegExp(`^(?:${path})$`, 'u'); return false; } catch { return true; }
};

/** The reads named by a path whose path does not compile, each told at `at`. */
const badPaths = (reads: unknown, at: string): string[] => Object.keys(mapOf(reads)).filter(badPath).map((read) => `${at}.${read} has a path that is no regular expression`);

/** The problems of the default answers laid under every sample (`shared/answers.json`): each read named as in `mock`, with whatever it answers. */
export function answersProblems(source: string, world: RecordWorld): string[] {
  let answers: unknown;
  try { answers = JSON.parse(source); } catch (error) { return [`is not JSON: ${error instanceof Error ? error.message : String(error)}`]; }
  if (!plain(answers)) return ['is not an object'];
  const missing = new Set<string>();
  const held = mapOf(taken(answers, world, missing, new Set()));
  const form = dataFormProblems({ answers: { mock: held } }).map((problem) => problem.replace(/^answers\.mock\./u, ''));
  return [...form, ...badPaths(held, 'mock'), ...[...missing].map((name) => `takes $shared ${name}, which the gallery does not have under shared/`)];
}

/** The problems of the data beside a record: an optional `shared`, then one entry for every shape and no other, each of the form of its schema (contexts/app/brand.md). */
export function dataProblems(source: string, doc: Readonly<Record<string, unknown>>, world: RecordWorld): string[] {
  let data: unknown;
  try { data = JSON.parse(source); } catch (error) { return [`is not JSON: ${error instanceof Error ? error.message : String(error)}`]; }
  if (!plain(data)) return ['is not an object'];
  const missing = new Set<string>();
  const held = Object.fromEntries(Object.entries(data as Record<string, unknown>).map(([key, value]) => [key, taken(value, world, missing, new Set())]).filter(([, value]) => value !== GONE)) as Record<string, unknown>;
  const written = Object.keys(data as Record<string, unknown>);
  const shapes = shapeAddresses(doc);
  const problems = dataFormProblems(held);
  const lacking = shapes.filter((shape) => !written.includes(shape));
  if (lacking.length > 0) problems.push(`has no entry for the shapes ${lacking.join(', ')}: write \`{}\` for one that needs no data`);
  const strange = written.filter((key) => key !== 'shared' && !shapes.includes(key));
  if (strange.length > 0) problems.push(`has ${strange.join(', ')}, which ${strange.length === 1 ? 'is no shape' : 'are no shapes'} of the record`);
  for (const [shape, entry] of Object.entries(held)) {
    const { now, rest, mock, patch } = mapOf(entry);
    problems.push(...badPaths(mock, `${shape}.mock`), ...badPaths(patch, `${shape}.patch`));
    if (text(now) && isoInstant(now) === null) problems.push(`${shape}.now is not an ISO timestamp with its zone`);
    for (const [row, answer] of (Array.isArray(rest) ? rest : []).map(mapOf).entries()) {
      if (text(answer['file']) && !world.exists(answer['file'])) problems.push(`${shape}.rest[${String(row)}].file names ${answer['file']}, which does not exist`);
    }
  }
  for (const name of missing) problems.push(`takes $shared ${name}, which the gallery does not have under shared/`);
  return problems;
}

/** The problems of the text of a record, each with its line. */
export function recordTextProblems(source: string, kind: ShapeKind, world: RecordWorld, planned = false, read: Record<string, unknown> | null = null): string[] {
  let doc: unknown = read;
  if (doc === null) try { doc = parseYaml(source); } catch (error) { return [`is not YAML: ${error instanceof Error ? error.message : String(error)}`]; }
  if (!plain(doc)) return ['is not a map'];
  return recordProblems(doc as Record<string, unknown>, kind, world, planned).map((problem) => withLine(source, problem));
}

/** The map a YAML text holds, or null. */
export function recordOf(source: string | null): Record<string, unknown> | null {
  if (source === null) return null;
  try { const value: unknown = parseYaml(source); return plain(value) ? value as Record<string, unknown> : null; } catch { return null; }
}

/** The parts of every thing of a record, with their ids. */
const partsOf = (doc: Readonly<Record<string, unknown>>): [string, Record<string, unknown>][] => shapeThings(doc, 'block').flatMap(({ value }) => Object.entries(mapOf(value['parts'])).map(([id, part]): [string, Record<string, unknown>] => [id, mapOf(part)]));

/** The parts of `base` a `now` no longer accounts for, with the actions they held: neither there by id, in the record or a view of it, nor named in the `was` of a part. */
export function lostParts(base: Record<string, unknown> | null, now: Record<string, unknown> | null): { id: string; actions: string[] }[] {
  if (base === null || now === null) return [];
  const kept = new Set(partsOf(now).flatMap(([id, part]) => [id, ...(texts(part['was']) ? part['was'] : [])]));
  const lost = new Map(partsOf(base).filter(([id, part]) => !kept.has(id) && part['place'] !== 'omitted').map(([id, part]) => [id, texts(part['actions']) ? part['actions'] : []]));
  return [...lost].map(([id, actions]) => ({ id, actions }));
}
