// shape-yaml.mts - the one record of the gallery (contexts/media/shape/record.yaml): `shape.yaml`, beside a component in `fe/`, holds what the component is made of (`parts`, each
// written once), its shapes (which parts each one `has`), the options weighed (`considered`), what its folder draws besides (`views`) and the one look (`review`); `shape.json`
// beside it holds the data the shapes are drawn from. The form of the record is its schema file (shape-form.mts). Pure functions: what a schema cannot say, the state of a
// review, the look to hand out and the brief a reviewer reads, and the parts a new version lost. The harness never calls a model, and a review never refuses anything.
import { isPlainObject as plain } from '../../engine/plain-object.mjs';
import { parseYaml } from '../../engine/yaml.mjs';
import { isoInstant, MAX_OPEN } from './screen-yaml.mjs';
import { dataFormProblems, formProblems, withLine } from './shape-form.mjs';

export const SHAPE_FILE = 'shape.yaml';
export const DATA_FILE = 'shape.json';
export const SHAPE_KINDS = Object.freeze(['block', 'page', 'layout', 'overlay'] as const);
export type ShapeKind = (typeof SHAPE_KINDS)[number];

/** The page that holds what a reviewer asks and in which order; the code repeats none of it. */
export const AUDIT_PAGE = 'contexts/ui/judge/order.yaml';

const NO_SHAPE = /(?:^|-)(?:loading|skeleton|error|failed|offline|not-found)$/u;
/** A choice as a record names it (contexts/ui/think/cite-choice.yaml). Its form alone is judged: the package carries no `contexts/ui`, so whether the choice and its row exist is judged by `starci check shape-pick`. */
const CHOICE = /^[a-z0-9-]+\.choose\.[a-z0-9-]+:[a-z0-9-]+$/u;
/** The `pick` of a part no row fits; its `why` says so. */
const NO_ROW = 'none';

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

/** The addresses a record says its pages are seen at, each once: `at` of the record, of a view and of a single shape. */
export function pageAddressesOf(doc: Readonly<Record<string, unknown>>, folder: ShapeKind): string[] {
  const pages = shapeThings(doc, folder).filter(({ kind }) => kind === 'page');
  const said = pages.flatMap(({ value }) => [value['at'], ...Object.values(mapOf(value['shapes'])).map((shape) => mapOf(shape)['at'])]);
  return [...new Set(said.filter(text))];
}

/** What draws a part and the choice it was made by; a part that is omitted or moved to another page is not drawn here. */
function choiceProblems(at: string, part: Record<string, unknown>, kind: ShapeKind): string[] {
  if (part['place'] === 'omitted' || part['place'] === 'page') return [];
  const problems: string[] = [];
  const stands = kind === 'page' ? ', beside why it stands there' : '';
  if (Array.isArray(part['component'])) problems.push(`${at}.component is a list: write one name, the piece that carries its decision; the choices of the other pieces go in the \`pick\` list (contexts/media/shape/parts.yaml)`);
  else if (!text(part['component'])) problems.push(`${at} has no component: write the one Grammar component that draws it, such as Select; of several pieces, the one that carries its decision (contexts/media/shape/parts.yaml)`);
  const pick = part['pick'];
  if (pick === undefined) problems.push(`${at} has no pick: write the choice and row it was made by, such as tabs.choose.level:region, or a list of them; where no row fits write \`pick: ${NO_ROW}\` and say so in its \`why\`${stands} (contexts/ui/think/cite-choice.yaml, contexts/media/shape/parts.yaml)`);
  else if (pick === NO_ROW) {
    if (!text(part['why'])) problems.push(`${at}.pick is ${NO_ROW} with no \`why\`: say there why no row fits${stands} (contexts/media/shape/parts.yaml)`);
  } else if (!(texts(pick) ? pick : [pick]).every((one) => typeof one === 'string' && CHOICE.test(one))) problems.push(`${at}.pick is not a choice and its row, such as tabs.choose.level:region, a list of them, or ${NO_ROW} with a \`why\` (contexts/ui/think/cite-choice.yaml)`);
  return problems;
}

/** The problems of one part the schema cannot say; a page says where each part stands and why (contexts/ui/structure/fold/part-place.yaml). */
function partProblems(at: string, value: Record<string, unknown>, kind: ShapeKind): string[] {
  const problems = choiceProblems(at, value, kind);
  const place = value['place'];
  if (kind === 'page' && place === undefined) problems.push(`${at} has no place: a page says where each part stands (contexts/ui/structure/fold/part-place.yaml)`);
  if (kind === 'page' && !text(value['why'])) problems.push(`${at} has no why: say why it stands there (contexts/ui/structure/fold/part-place.yaml)`);
  if ((place === 'setting' || place === 'accordion') && !text(value['answer'])) problems.push(`${at}.answer is missing: a closed ${place} shows its value (contexts/ui/structure/fold/part-place.yaml)`);
  if (place === 'page' && !text(value['to'])) problems.push(`${at}.to is missing: name the page that holds it now (contexts/ui/structure/fold/closed-row.yaml)`);
  if (value['urgent'] === true && text(place) && place !== 'open') problems.push(`${at} is urgent and its place is ${place}: what waits on the reader is open (contexts/ui/structure/fold/part-place.yaml)`);
  if (place === 'omitted' && value['actions'] !== undefined) problems.push(`${at} is omitted and still has actions: move each to the part that holds it now (contexts/ui/structure/fold/part-place.yaml)`);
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
    if (open.length > MAX_OPEN && !text(thing['workspace'])) problems.push(`${here} has ${String(open.length)} open parts (${open.join(', ')}), at most ${String(MAX_OPEN)}: fold, move or omit the others, or write workspace: <reason> (contexts/ui/structure/fold/open-regions.yaml)`);
  }
  const unused = Object.keys(parts).filter((id) => !used.has(id) && !['omitted', 'page'].includes(String(placeOf(id))));
  if (unused.length > 0) problems.push(`${prefix}parts ${unused.join(', ')} are in no shape: name them under \`has\`, or drop them`);
  return problems;
}

/** The problems of one thing of a record: its kind, its parts and its shapes. */
function thingProblems(thing: ShapeThing, doc: Readonly<Record<string, unknown>>, folder: ShapeKind): string[] {
  const { value, kind, prefix, view } = thing;
  const problems: string[] = [];
  if (value['kind'] === folder) problems.push(`${prefix}kind is ${folder}, which its folder says: write kind only for another (contexts/media/shape/shelves.yaml)`);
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

/** The problems of the data beside a record: an optional `shared`, then one entry for every shape and no other, each of the form of its schema (contexts/media/shape/data.yaml). */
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
export function recordTextProblems(source: string, kind: ShapeKind, world: RecordWorld, planned = false): string[] {
  let doc: unknown;
  try { doc = parseYaml(source); } catch (error) { return [`is not YAML: ${error instanceof Error ? error.message : String(error)}`]; }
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

export type ReviewState = 'none' | 'waiting' | 'needs-owner' | 'open' | 'stale' | 'ok';

/** The first four of `items`, then how many more. */
const some = (items: readonly string[]): string => `${items.slice(0, 4).join(', ')}${items.length > 4 ? `, and ${String(items.length - 4)} more` : ''}`;

/**
 * Where the one look at a record stands: `none` (nobody has looked), `waiting` (the look is handed out and its findings are not written), `needs-owner` (the reviewer asks the
 * owner), `open` (a finding is not answered), `stale` (a shape no look saw) or `ok`. A later change of how a shape is drawn opens nothing (contexts/media/shape/review.yaml).
 */
export function reviewState(doc: Readonly<Record<string, unknown>>): { state: ReviewState; detail: string } {
  if (!plain(doc['review'])) return { state: 'none', detail: 'nobody has looked yet' };
  const review = doc['review'] as Record<string, unknown>;
  if (!Array.isArray(review['findings'])) return { state: 'waiting', detail: 'the findings are not written yet' };
  if (text(review['ask'])) return { state: 'needs-owner', detail: 'the reviewer asks the owner' };
  const open = review['findings'].filter((finding) => mapOf(finding)['verdict'] === 'open').length;
  if (open > 0) return { state: 'open', detail: `${String(open)} open` };
  const unseen = unseenShapes(doc);
  if (unseen.length > 0) return { state: 'stale', detail: `never looked at ${some(unseen)}` };
  return { state: 'ok', detail: `looked at by ${String(review['by'])}` };
}

/** The shapes of a record no look saw. */
export function unseenShapes(doc: Readonly<Record<string, unknown>>): string[] {
  const seen = mapOf(doc['review'])['seen'];
  const held = new Set(Array.isArray(seen) ? seen : []);
  return shapeAddresses(doc).filter((shape) => !held.has(shape));
}

/** One record with the look handed out: the shapes to look at, or why none is due. */
export type NextReview = { value: Record<string, unknown>; shapes: string[] } | { error: string };

/** Hands out the look at a record: its first, the one a new shape asks for, the one that was never written, or (`again`, on the owner's word) one more over every shape. */
export function nextReview(doc: Readonly<Record<string, unknown>>, { by, now, again = false }: { by?: string | undefined; now: string; again?: boolean }): NextReview {
  const before = plain(doc['review']) ? doc['review'] as unknown as Review : undefined;
  const { state, detail } = reviewState(doc);
  if (!again && (state === 'ok' || state === 'open' || state === 'needs-owner')) {
    const why = state === 'ok' ? 'it was looked at, and no shape is new' : `${detail}: ${state === 'open' ? 'the builder answers each finding' : 'the owner answers, and `ask` is removed'}`;
    return { error: `gets no second look (${why}); a new one only when the owner asks, with --again` };
  }
  const model = by ?? before?.by;
  if (!text(model)) return { error: 'needs --by <model>, the model that looks' };
  const all = shapeAddresses(doc);
  const shapes = again || before === undefined || state === 'waiting' ? all : unseenShapes(doc);
  const seen = again || before === undefined ? all : [...new Set([...before.seen.filter((shape) => all.includes(shape)), ...shapes])];
  const review: Review = { by: model, at: now, seen, findings: null };
  return { value: { ...doc, review }, shapes };
}

/** What a reviewer is handed: the page that holds the questions, the sheet with every shape to look at and the records to write in; no part and no reason. */
export function reviewBrief({ sheet, records }: { sheet: string; records: readonly { file: string; shapes: readonly string[] }[] }): string {
  return [
    `# One quick look at ${String(records.length)} record${records.length === 1 ? '' : 's'}`,
    '',
    `Read \`${AUDIT_PAGE}\` first. You did not build these; you find, you do not fix.`,
    'Look once: all shapes of a record together on the sheet, 390 beside 1440; open large only what looks doubtful or cannot be read.',
    '',
    `Sheet: ${sheet}`,
    '',
    '## Records',
    ...records.map(({ file, shapes }) => `- ${file}: ${shapes.join(', ')}`),
    '',
    'In the `review` of each, write `findings`: `[]` when nothing is wrong, else one `{ shape, says, fix, verdict: open }` per fault a user would feel (wrong, hidden, unreadable, broken, against a settled law).',
    '`ask` only for a real question to the owner. Read nothing else of the record.',
  ].join('\n');
}
