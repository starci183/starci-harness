// shape-yaml.mts - the one record of the gallery, schema 2 (contexts/project/gallery.md PROJECT-GALLERY-11): `gallery/shapes/<kind>s/<Name>/shape.yaml` holds what a block, a page, a
// layout or an overlay is made of (`parts`, each written once), its shapes (which parts each one `has`), the options weighed (`considered`) and the review (`review`: the models that
// built and reviewed it, and per round the pictures it judged and what it found). Pure functions: the validator, the state of a review, the next round and the brief a reviewer reads,
// and the parts a new version lost. The harness never calls a model, and a review never refuses anything (owner 2026-11-27).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { isPlainObject as plain } from '../../engine/plain-object.mjs';
import { parseYaml, stringifyYaml } from '../../engine/yaml.mjs';
import { grammarFamilyFor } from '../lib/grammar-lint.mjs';
import { isoInstant, MAX_OPEN, PLACES } from './screen-yaml.mjs';
import { openHfs } from './slots.mjs';

export const SHAPE_FILE = 'shape.yaml';
export const SHAPE_KINDS = Object.freeze(['block', 'page', 'layout', 'overlay'] as const);
export type ShapeKind = (typeof SHAPE_KINDS)[number];
/** The schema a record is written in; schema 1 is a record from before the parts were written once. */
export const SHAPE_SCHEMA = 2;
/** The folder of the sample data a shape names, inside the gallery folder. */
export const DATA_DIR = 'data';
/** A finding is open until the builder settled it: `fixed`, or `kept` with the reason. */
export const REVIEW_VERDICTS = Object.freeze(['open', 'fixed', 'kept'] as const);
/** Where a finding is fixed: on the page, in the Grammar, or in the rule (contexts/grammars/contributing.md, finding.choose.root). */
export const FINDING_ROOTS = Object.freeze(['page', 'grammar', 'law'] as const);
export const MAX_REVIEW_ROUNDS = 4;

/** What a reviewer asks of each kind, on top of the parts. */
export const REVIEW_ASKS: Readonly<Record<ShapeKind, readonly string[]>> = Object.freeze({
  block: [
    'Is every part the shape `has` on its picture, and nothing on the picture that is in no part?',
    'Is every action of those parts there to press? Compare with the code: which one was lost?',
    'Does each picture show the shape it is named after, or another one?',
    'Is the skeleton made of the same parts, with no word that is not true yet?',
  ],
  page: [
    `Does what the reader must do now stand first? Does each part stand where its place says, with at most ${String(MAX_OPEN)} open (LAYOUT-7)?`,
    'Do words stand on the ground, a surface only round what is pressed or is an object (LAYOUT-8)?',
    'Which part is the weakest, and what would be its better place? Weigh it under `considered`.',
    'Is it really two pages?',
  ],
  layout: [
    'Is the frame whole at 1440 and 390: the menu, the header, the way back? Does anything run off the edge or wrap?',
    'Is the one place the reader stands in marked, and only that one?',
  ],
  overlay: [
    'Is it worth leaving the page for? A single field or a yes is a row or a menu item (LAYOUT-7).',
    'Is there one main button that says what it does, and a clear way out?',
    'At 390, does the content scroll while the buttons stay?',
  ],
});
/**
 * How a reviewer thinks, in this order (contexts/project/gallery.md PROJECT-GALLERY-12): a wrong answer high up is settled before a lower one is discussed, since a page with the wrong job
 * is not saved by straight edges. Each question can be pointed at on the picture, so taste is not one reader's mood.
 */
export const REVIEW_STEPS: readonly { ask: string; look: string; law: string }[] = Object.freeze([
  { ask: 'What did the reader come here to do?', look: 'Say it in one sentence. When you cannot, stop there: that is the finding.', law: 'CONTENT-1' },
  { ask: 'Half close your eyes: what do you see first?', look: 'It is the answer to 1, and the only loud thing. One filled button in a view.', law: 'contexts/ui/composition.md Hierarchy, Action and CTA' },
  { ask: 'Which parts earn standing open?', look: `At most ${String(MAX_OPEN)}. A figure said above is not told again below. The rest is a row, an accordion, a dialog or its own page.`, law: 'LAYOUT-7' },
  { ask: 'Does this part need a surface?', look: 'Words stand on the ground; a surface is round what is pressed or is an object, and not much bigger than what it holds. Does every pressable list on the page stand in one surface (a list column alone on a phone too), and is nothing that is only read boxed? A field parts from the ground it stands on. An empty or failed notice alone in a big pane stands in its middle, never under its top edge.', law: 'LAYOUT-8, empty-state.choose.place' },
  { ask: 'Which situation is this, and what does the Grammar say to use?', look: 'Find the row in contexts/ui/pick and compare it with what the code draws with; the list "Picked and drawn" is where the tool saw the two differ, and each line there is answered. Another component is a finding however good it looks; so is one drawn by hand that exists, or the right one in the wrong kind.', law: 'contexts/ui/pick' },
  { ask: 'Has each chip, each colour and each motion a reason?', look: 'A chip says how far the work is, one on a row: a kind, a level, a word as normal or one the filter already says is no chip. Success, warning and danger report a state and never name a category. At most one card on a page moves.', law: 'chip.choose.repeat, ACCENT-5, ACCENT-6' },
  { ask: 'Are the words and the numbers true?', look: 'The language of the app, no raw code, id or engine text; the numbers on one picture agree with each other.', law: 'contexts/ui/content.md' },
  { ask: 'What can go, and which edge breaks?', look: 'Name the job of each element: one with none goes, and so does a second button or a second title for the same thing. Edges line up, near things belong together; the controls of one line have one height, every label is on one line, no hole and no crowded corner.', law: 'DISCIPLINE-1, HIERARCHY-2, contexts/ui/presentation.md Space' },
  { ask: 'And the other shapes?', look: 'Empty, full, locked, 390. Beside the reviewed neighbours, does it look like the same product: the same head, the same rows, the same empty state?', law: 'PROJECT-GALLERY-11' },
]);
/** What a reviewer asks on top of the shared questions, by the Grammar family the app declares: how that family draws things (contexts/grammars/<family>/look.md owns each answer). */
export const FAMILY_ASKS: Readonly<Record<string, readonly string[]>> = Object.freeze({
  core: [
    'Is every field white on the grey ground, and grey inside a white surface? White on white, or grey on grey, is a finding.',
    'Is every control 40 high?',
  ],
  'offset-pop': [
    'Has every field its ink line all round, on whatever ground it stands?',
    'Does a wall (the hard edge under a thing) stand only under what is pressed? What is only read is flat.',
  ],
});
/** The pages of one family a reviewer reads after the shared laws; never another family's. */
const familyLaws = (family: string): string[] => ['README.md', 'look.md', 'layout.md'].map((page) => `contexts/grammars/${family}/${page}`);

/** The laws a reviewer reads before the pictures. */
export const REVIEW_LAWS: readonly string[] = Object.freeze(['contexts/ui/pick/index.yaml', 'contexts/ui/composition.md', 'contexts/ui/presentation.md', 'contexts/ui/content.md']);

const KEBAB = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;
const DATA_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*(?:\/[a-z0-9]+(?:-[a-z0-9]+)*)*$/u;
const SHA256 = /^[0-9a-f]{64}$/u;
const NO_SHAPE = /(?:^|-)(?:loading|skeleton|error|failed|offline|not-found)$/u;
const AT = /^\/\S*$/u;
const PICK = /^[a-z0-9-]+(?:\.[a-z0-9-]+)+:[a-z0-9-]+$/u;
const PICTURE = /^[a-z0-9]+(?:-[a-z0-9]+)*\.(?:1440|390)$/u;
const WIDTHS = ['1440', '390'] as const;
const RECORD_KEYS = new Set(['schema', 'kind', 'title', 'area', 'source', 'with', 'component', 'select', 'app', 'at', 'data', 'questions', 'workspace', 'form', 'parts', 'shapes', 'considered', 'review']);
const PART_KEYS = new Set(['title', 'shows', 'why', 'actions', 'place', 'answer', 'to', 'urgent', 'was', 'pick']);
const SHAPE_KEYS = new Set(['title', 'has', 'covers', 'loading', 'widths', 'at', 'data', 'select']);

const text = (value: unknown): value is string => typeof value === 'string' && value.trim() !== '';
const texts = (value: unknown): value is string[] => Array.isArray(value) && value.length > 0 && value.every(text);
const strange = (value: object, known: ReadonlySet<string>): string => Object.keys(value).filter((key) => !known.has(key)).join(', ');

/** The answer one Grammar family gives to one row of the pick files (contexts/ui/pick). */
export interface PickAnswer {
  /** `<choice>:<row>`, what a part writes under `pick`. */
  readonly ref: string; readonly choice: string; readonly row: string; readonly when: string;
  /** One exported component of the family, or `none`. */
  readonly use: string;
  /** The components wrongly taken in its place, each with why. */
  readonly not: Readonly<Record<string, string>>;
}
/** The pick files as the CLI hands them over (`harness.pick`): contexts/ ships with the CLI, never with this package (cli/src/core/contexts/pick.ts). */
export interface PickBook {
  readonly has: (ref: string) => boolean;
  readonly near: (ref: string) => readonly string[];
  readonly answer: (ref: string, family: string) => PickAnswer | undefined;
  readonly rows: (choice: string, family: string) => readonly PickAnswer[];
  readonly using: (component: string, family: string) => readonly PickAnswer[];
  readonly decide: (choice: string, facts: Readonly<Record<string, number | string | boolean>>, family: string) => PickAnswer | undefined;
  readonly suggest: (component: string, facts: Readonly<Record<string, number | string | boolean>>, family: string) => PickAnswer | undefined;
}

/** What a record is checked against: whether a repository path, a sample of `gallery/data` and a gallery record exist, and the rows a part may pick. */
export interface RecordWorld {
  exists: (rel: string) => boolean;
  data: (name: string) => boolean;
  /** Absent when the package runs without the CLI: a `pick` is then judged by its form only. */
  pick?: PickBook | undefined;
}

export interface Finding { shape: string; law: string; says: string; /** Where it is fixed; left out, on the page. */ root?: (typeof FINDING_ROOTS)[number]; verdict: (typeof REVIEW_VERDICTS)[number]; why?: string }
export interface ReviewRound { n: number; at: string; shots: Record<string, string>; /** null while the round waits for its reviewer. */ findings: Finding[] | null }
/** Something ugly or awkward that no law covers, on the picture `<shape>.<width>` it was seen on: the owner decides whether it becomes a law. */
export interface Proposal { picture: string; says: string }
export interface Review { builder: string; reviewer: string; rounds: ReviewRound[]; escalate?: string; proposals?: Proposal[] }

/** The problems of one part; a page says where each part stands and why (LAYOUT-7). */
function partProblems(id: string, value: unknown, kind: ShapeKind, book?: PickBook): string[] {
  if (!KEBAB.test(id)) return [`parts.${id} is not kebab case`];
  if (!plain(value)) return [`parts.${id} is not a map with a title`];
  const problems: string[] = [];
  const at = `parts.${id}`;
  const extra = strange(value, PART_KEYS);
  if (extra !== '') problems.push(`${at} has unknown keys ${extra}`);
  if (!text(value['title'])) problems.push(`${at} has no title`);
  for (const key of ['shows', 'why', 'answer', 'to'] as const) if (value[key] !== undefined && !text(value[key])) problems.push(`${at}.${key} is not a text`);
  if (value['actions'] !== undefined && !texts(value['actions'])) problems.push(`${at}.actions is not a list of the words on its controls`);
  if (value['urgent'] !== undefined && typeof value['urgent'] !== 'boolean') problems.push(`${at}.urgent is not true or false`);
  if (value['was'] !== undefined && !(texts(value['was']) && value['was'].every((old) => KEBAB.test(old)))) problems.push(`${at}.was is not a list of the ids of the parts it replaces`);
  const pick = value['pick'];
  if (pick !== undefined && !(text(pick) && PICK.test(pick))) problems.push(`${at}.pick is ${JSON.stringify(pick)}: write <id>:<row> of contexts/ui/pick, such as select.choose.role:words`);
  else if (text(pick) && book?.has(pick) === false) {
    const near = book.near(pick);
    problems.push(`${at}.pick names ${pick}, which contexts/ui/pick does not have${near.length === 0 ? '' : ` (near: ${near.join(', ')})`}`);
  }
  const place = value['place'];
  const isPlaced = typeof place === 'string' && (PLACES as readonly string[]).includes(place);
  if (place !== undefined && !isPlaced) problems.push(`${at}.place is ${JSON.stringify(place)}: write one of ${PLACES.join(', ')} (LAYOUT-7)`);
  if (kind === 'page' && place === undefined) problems.push(`${at} has no place: a page says where each part stands, one of ${PLACES.join(', ')} (LAYOUT-7)`);
  if (kind === 'page' && !text(value['why'])) problems.push(`${at} has no why: say why it stands there (LAYOUT-7)`);
  if ((place === 'setting' || place === 'accordion') && !text(value['answer'])) problems.push(`${at}.answer is missing: a closed ${place} shows its value (LAYOUT-7)`);
  if (place === 'page' && !text(value['to'])) problems.push(`${at}.to is missing: name the page that holds it now (LAYOUT-7)`);
  if (value['urgent'] === true && isPlaced && place !== 'open') problems.push(`${at} is urgent and its place is ${place}: what waits on the reader is open (LAYOUT-7)`);
  if (place === 'omitted' && value['actions'] !== undefined) problems.push(`${at} is omitted and still has actions: move each to the part that holds it now (LAYOUT-7)`);
  return problems;
}

/** The problems of the shapes, against the parts they are made of. */
function shapesProblems(shapes: Record<string, unknown>, parts: Record<string, unknown>, doc: Record<string, unknown>, world: RecordWorld): string[] {
  const problems: string[] = [];
  const made = new Map<string, string>();
  const used = new Set<string>();
  for (const [id, value] of Object.entries(shapes)) {
    const at = `shapes.${id}`;
    if (!KEBAB.test(id)) { problems.push(`${at} is not kebab case`); continue; }
    if (!plain(value)) { problems.push(`${at} is not a map`); continue; }
    if (NO_SHAPE.test(id)) problems.push(`${at}: loading and a failed read are no shapes; the skeleton is \`loading: true\` on the shape it borrows`);
    const extra = strange(value, SHAPE_KEYS);
    if (extra !== '') problems.push(`${at} has unknown keys ${extra}${'state' in value ? `: the answers of a sample live in gallery/${DATA_DIR}/, named by \`data\`` : ''}`);
    if (!text(value['title'])) problems.push(`${at} has no title`);
    const has = value['has'];
    if (!texts(has)) problems.push(`${at} has no \`has\`, the ids of the parts it is made of`);
    else {
      const unknown = has.filter((part) => !(part in parts));
      if (unknown.length > 0) problems.push(`${at}.has names ${unknown.join(', ')}, which \`parts\` does not have`);
      const twice = has.filter((part, index) => has.indexOf(part) !== index);
      if (twice.length > 0) problems.push(`${at}.has names ${twice.join(', ')} twice`);
      for (const part of has) used.add(part);
      const gone = has.filter((part) => plain(parts[part]) && (parts[part] as Record<string, unknown>)['place'] === 'omitted');
      if (gone.length > 0) problems.push(`${at}.has names ${gone.join(', ')}, which is omitted: no shape is made of it`);
      const key = [...has].sort().join('|');
      const same = made.get(key);
      if (same !== undefined) problems.push(`${id} has the same parts as ${same}: they are one shape, name the case under its \`covers\``);
      else made.set(key, id);
      const open = has.filter((part) => plain(parts[part]) && (parts[part] as Record<string, unknown>)['place'] === 'open');
      if (open.length > MAX_OPEN && !text(doc['workspace'])) problems.push(`${at} has ${String(open.length)} open parts (${open.join(', ')}), at most ${String(MAX_OPEN)}: fold, move or omit the others, or write workspace: <reason> (LAYOUT-7)`);
    }
    if (value['covers'] !== undefined && !texts(value['covers'])) problems.push(`${at}.covers is not a list of the cases that share the shape`);
    if (value['loading'] !== undefined && typeof value['loading'] !== 'boolean') problems.push(`${at}.loading is not true or false`);
    const widths = value['widths'];
    if (widths !== undefined && !(Array.isArray(widths) && widths.length === 1 && (widths[0] === 1440 || widths[0] === 390))) problems.push(`${at}.widths is [1440] or [390], and absent when the shape stands at both`);
    if (value['at'] !== undefined && !(text(value['at']) && AT.test(value['at']))) problems.push(`${at}.at is not an address starting with "/"`);
    if (value['at'] === undefined && doc['at'] === undefined) problems.push(`${at} has no \`at\`, and the record has none: say the address it is seen at`);
    if (value['data'] !== undefined && value['data'] !== null && !(text(value['data']) && DATA_NAME.test(value['data']) && world.data(value['data']))) problems.push(`${at}.data names ${JSON.stringify(value['data'])}, which gallery/${DATA_DIR}/ does not have`);
  }
  const unused = Object.entries(parts).filter(([id, part]) => !used.has(id) && !(plain(part) && ['omitted', 'page'].includes(String(part['place'])))).map(([id]) => id);
  if (unused.length > 0) problems.push(`parts ${unused.join(', ')} are in no shape: name them under \`has\`, or drop them`);
  return problems;
}

/** The problems of the review; empty for `null` (not reviewed yet). */
export function reviewProblems(review: unknown, shapes: Readonly<Record<string, unknown>>): string[] {
  if (review === null || review === undefined) return [];
  if (!plain(review)) return ['review is neither null nor a map'];
  const problems: string[] = [];
  const extra = strange(review, new Set(['builder', 'reviewer', 'rounds', 'escalate', 'proposals']));
  if (extra !== '') problems.push(`review has unknown keys ${extra}`);
  for (const side of ['builder', 'reviewer'] as const) if (!text(review[side])) problems.push(`review.${side} is not the model that did it, such as claude-opus-5-6`);
  if (review['escalate'] !== undefined && !text(review['escalate'])) problems.push('review.escalate is not the question for the owner');
  const proposals = review['proposals'];
  if (proposals !== undefined && !(Array.isArray(proposals) && proposals.every((one) => plain(one) && strange(one, new Set(['picture', 'says'])) === '' && text(one['picture']) && PICTURE.test(one['picture']) && text(one['says'])))) problems.push('review.proposals is not a list of { picture: <shape>.<width>, says }');
  const rounds = review['rounds'];
  if (!Array.isArray(rounds) || rounds.length === 0) return [...problems, 'review.rounds is empty: review is null until its first round'];
  for (const [index, round] of rounds.entries()) {
    const at = `review.rounds[${String(index)}]`;
    if (!plain(round)) { problems.push(`${at} is not a map`); continue; }
    if (round['n'] !== index + 1) problems.push(`${at}.n is ${JSON.stringify(round['n'])}, expected ${String(index + 1)}`);
    if (isoInstant(round['at']) === null) problems.push(`${at}.at is not an ISO timestamp with its zone`);
    const shots = round['shots'];
    if (!plain(shots) || Object.values(shots).some((sha) => typeof sha !== 'string' || !SHA256.test(sha))) problems.push(`${at}.shots is not a map of a picture (<shape>.<width>) to its sha256`);
    const findings = round['findings'];
    if (findings === null) {
      if (index < rounds.length - 1) problems.push(`${at}.findings is empty and a later round stands: only the last round waits for its reviewer`);
      continue;
    }
    if (!Array.isArray(findings)) { problems.push(`${at}.findings is not a list ([] when the reviewer found nothing, null while the round waits)`); continue; }
    for (const [row, finding] of findings.entries()) {
      const here = `${at}.findings[${String(row)}]`;
      if (!plain(finding) || !text(finding['shape']) || !text(finding['says'])) { problems.push(`${here} needs shape and says`); continue; }
      if (!text(finding['law'])) problems.push(`${here} has no law: name what it breaks (LAYOUT-7, a row of contexts/ui/pick, a Grammar component); what breaks none is a proposal for a law, under review.proposals`);
      if (!(finding['shape'] in shapes) && index === rounds.length - 1) problems.push(`${here}.shape is ${finding['shape']}, which the record does not have`);
      const root = finding['root'];
      if (root !== undefined && !(FINDING_ROOTS as readonly unknown[]).includes(root)) problems.push(`${here}.root is ${JSON.stringify(root)}, not ${FINDING_ROOTS.join(', ')}: where the fault is fixed`);
      const verdict = finding['verdict'];
      if (typeof verdict !== 'string' || !(REVIEW_VERDICTS as readonly string[]).includes(verdict)) problems.push(`${here}.verdict is ${JSON.stringify(verdict)}, not ${REVIEW_VERDICTS.join(', ')}`);
      else if (verdict === 'kept' && !text(finding['why'])) problems.push(`${here} is kept with no why: say why it stays`);
    }
  }
  return problems;
}

/** The problems of a schema 2 record of `kind`; empty when it is well formed. */
export function recordProblems(doc: Record<string, unknown>, kind: ShapeKind, world: RecordWorld): string[] {
  const problems: string[] = [];
  const extra = strange(doc, RECORD_KEYS);
  if (extra !== '') problems.push(`has unknown keys ${extra}`);
  if (doc['kind'] !== kind) problems.push(`needs kind: ${kind}, the kind of its folder`);
  if (!text(doc['title'])) problems.push('needs a title');
  if (!text(doc['area']) || !KEBAB.test(doc['area'])) problems.push('needs area, the part of the product it belongs to, in kebab case');
  if (!text(doc['source']) || !world.exists(doc['source'])) problems.push(`needs source, the folder or file that draws it${text(doc['source']) ? ` (${doc['source']} does not exist)` : ''}`);
  if (doc['with'] !== undefined && !texts(doc['with'])) problems.push('with is not a list of the folders drawn as parts of it');
  else for (const part of (doc['with'] ?? []) as string[]) if (!world.exists(part)) problems.push(`with names ${part}, which does not exist`);
  for (const key of ['component', 'select', 'app', 'workspace', 'form'] as const) if (doc[key] !== undefined && !text(doc[key])) problems.push(`${key} is not a text`);
  if (doc['at'] !== undefined && !(text(doc['at']) && AT.test(doc['at']))) problems.push('at is not an address starting with "/"');
  if (kind === 'page' && doc['at'] === undefined) problems.push('needs at, the route of the page');
  if (doc['data'] !== undefined && !(text(doc['data']) && DATA_NAME.test(doc['data']) && world.data(doc['data']))) problems.push(`data names ${JSON.stringify(doc['data'])}, which gallery/${DATA_DIR}/ does not have`);
  if (doc['questions'] !== undefined && !(texts(doc['questions']) && doc['questions'].length <= 3)) problems.push('questions is the 1 to 3 questions of its reader, each a text');
  if (doc['considered'] !== undefined && !(Array.isArray(doc['considered']) && doc['considered'].every((one) => plain(one) && text(one['option']) && typeof one['chosen'] === 'boolean' && text(one['why'])))) problems.push('considered is not a list of { option, chosen, why }');
  if (!('review' in doc)) problems.push('has no review: null until its first round');
  const parts = doc['parts'];
  const shapes = doc['shapes'];
  if (!plain(parts) || Object.keys(parts).length === 0) problems.push('needs parts, a map of what it is made of, each written once');
  else for (const [id, part] of Object.entries(parts)) problems.push(...partProblems(id, part, kind, world.pick));
  if (!plain(shapes) || Object.keys(shapes).length === 0) return [...problems, 'needs shapes, a map with one entry per shape'];
  if (plain(parts)) problems.push(...shapesProblems(shapes, parts, doc, world));
  const flags = Object.values(shapes).map((shape) => (plain(shape) ? shape['loading'] : undefined));
  if ((kind === 'block' || kind === 'page') && !flags.some((flag) => typeof flag === 'boolean')) problems.push('says nowhere whether it loads: `loading: true` on the shape its skeleton borrows, or `loading: false` when it reads nothing');
  return [...problems, ...reviewProblems(doc['review'], shapes)];
}

/** The map a YAML text holds, or null. */
export function recordOf(source: string | null): Record<string, unknown> | null {
  if (source === null) return null;
  try { const value: unknown = parseYaml(source); return plain(value) ? value : null; } catch { return null; }
}

/** The parts of `base` a schema 2 `now` no longer accounts for, with the actions they held: neither there by id nor named in the `was` of a part. */
export function lostParts(base: Record<string, unknown> | null, now: Record<string, unknown> | null): { id: string; actions: string[] }[] {
  if (base?.['schema'] !== SHAPE_SCHEMA || now?.['schema'] !== SHAPE_SCHEMA || !plain(base['parts']) || !plain(now['parts'])) return [];
  const kept = new Set(Object.entries(now['parts']).flatMap(([id, part]) => [id, ...(plain(part) && texts(part['was']) ? part['was'] : [])]));
  return Object.entries(base['parts'])
    .filter(([id, part]) => !kept.has(id) && !(plain(part) && part['place'] === 'omitted'))
    .map(([id, part]) => ({ id, actions: plain(part) && texts(part['actions']) ? part['actions'] : [] }));
}

/** The pictures the shapes of a record ask for, `<shape>.<width>`, in order. */
export function shotKeys(doc: Record<string, unknown>): string[] {
  const shapes = plain(doc['shapes']) ? doc['shapes'] : {};
  return Object.entries(shapes).flatMap(([id, shape]) => {
    const widths = plain(shape) && Array.isArray(shape['widths']) ? (shape['widths'] as unknown[]).map(String) : null;
    return WIDTHS.filter((width) => widths === null || widths.includes(width)).map((width) => `${id}.${width}`);
  });
}

/** The sha256 of each picture of the record that is on this machine. */
export function shotsOf(dir: string, doc: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const key of shotKeys(doc)) {
    try { out[key] = crypto.createHash('sha256').update(fs.readFileSync(path.join(dir, `${key}.png`))).digest('hex'); } catch { /* not shot on this machine */ }
  }
  return out;
}

export type ReviewState = 'none' | 'waiting' | 'open' | 'needs-owner' | 'stale' | 'ok';

/**
 * Where the review of a record stands: `none` (never reviewed), `waiting` (its last round waits for the reviewer), `open` (a finding is not settled), `needs-owner` (open after round
 * four), `stale` (the last round never judged one of its shapes, or a picture on this machine is not the one it judged), or `ok`. A picture absent from this machine is not stale: a fresh checkout has none.
 */
export function reviewState(doc: Record<string, unknown>, disk: Readonly<Record<string, string>>): { state: ReviewState; detail: string } {
  const review = doc['review'];
  if (!plain(review)) return { state: 'none', detail: 'not reviewed yet' };
  const { rounds } = review as unknown as Review;
  const last = Array.isArray(rounds) ? rounds.at(-1) : undefined;
  if (last === undefined) return { state: 'none', detail: 'not reviewed yet' };
  if (!Array.isArray(last.findings)) return { state: 'waiting', detail: `round ${String(last.n)} waits for its reviewer` };
  const open = last.findings.filter((finding) => finding.verdict === 'open');
  if (open.length > 0) return last.n >= MAX_REVIEW_ROUNDS ? { state: 'needs-owner', detail: `${String(open.length)} open after round ${String(last.n)}` } : { state: 'open', detail: `round ${String(last.n)}: ${String(open.length)} open` };
  const unseen = shotKeys(doc).filter((key) => last.shots[key] === undefined);
  if (unseen.length > 0) return { state: 'stale', detail: `round ${String(last.n)} never judged ${unseen.slice(0, 4).join(', ')}${unseen.length > 4 ? `, and ${String(unseen.length - 4)} more` : ''}` };
  const changed = Object.entries(disk).filter(([key, sha]) => last.shots[key] !== sha).map(([key]) => key);
  if (changed.length > 0) return { state: 'stale', detail: `not the picture round ${String(last.n)} judged: ${changed.slice(0, 4).join(', ')}${changed.length > 4 ? `, and ${String(changed.length - 4)} more` : ''}` };
  return { state: 'ok', detail: `${String(rounds.length)} round${rounds.length === 1 ? '' : 's'}, reviewed by ${review['reviewer'] as string}` };
}

/** The record with its next review round prepared: the pictures taken now, and `findings: null` for the reviewer to fill. */
export function nextReview(doc: Record<string, unknown>, { disk, builder, reviewer, now }: { disk: Readonly<Record<string, string>>; builder?: string | undefined; reviewer?: string | undefined; now: string }): { value: Record<string, unknown>; note: string } | { error: string } {
  const missing = shotKeys(doc).filter((key) => disk[key] === undefined);
  if (missing.length > 0) return { error: `has no picture ${missing.slice(0, 6).map((key) => `${key}.png`).join(', ')}${missing.length > 6 ? ` and ${String(missing.length - 6)} more` : ''}: shoot it with gallery-shooter first` };
  const value = structuredClone(doc);
  const review = (plain(value['review']) ? value['review'] : { builder: '', reviewer: '', rounds: [] }) as unknown as Review;
  if (builder !== undefined) review.builder = builder;
  if (reviewer !== undefined) review.reviewer = reviewer;
  if (!text(review.builder) || !text(review.reviewer)) return { error: 'needs --builder <model> and --reviewer <model> for its first round' };
  const last = review.rounds.at(-1);
  value['review'] = review;
  if (last !== undefined && last.findings === null) {
    last.shots = { ...disk };
    return { value, note: `round ${String(last.n)} still waits for its reviewer; its pictures are the ones on this machine now` };
  }
  if (last !== undefined && last.n >= MAX_REVIEW_ROUNDS && last.findings?.some((finding) => finding.verdict === 'open') === true) return { error: `is still open after round ${String(last.n)}: write review.escalate with the question for the owner` };
  // a record settled after its fourth round and changed since starts again: the closed rounds stay in git history
  if (last !== undefined && last.n >= MAX_REVIEW_ROUNDS) review.rounds = [];
  const n = review.rounds.length + 1;
  review.rounds.push({ n, at: now, shots: { ...disk }, findings: null });
  return { value, note: `round ${String(n)} prepared` };
}

/**
 * The Grammar family the app declares (hfs.json `sides.fe.grammar`), or why it is not known.
 * A review never refuses, so an undeclared or unknown family leaves the shared questions and says so.
 */
export function familyOf(repoRoot: string): { family: string } | { unknown: string } {
  try {
    const { repo } = openHfs({ repoRoot });
    return { family: grammarFamilyFor(repo.grammar ?? repo.sides?.fe?.grammar).id };
  } catch (error) { return { unknown: (error as Error).message }; }
}
/** The family of the app a record belongs to: the folder the record `file` is relative to, read from a picture beside it. */
function declaredFamily(file: string, pictures: readonly string[]): { family: string } | { unknown: string } {
  const beside = `/${path.posix.dirname(file)}/`;
  const at = pictures[0]?.lastIndexOf(beside) ?? -1;
  if (at === -1) return { unknown: 'no picture stands beside the record' };
  return familyOf((pictures[0] as string).slice(0, at));
}

/** The brief a reviewer reads. */
export function reviewBrief({ id, file, doc, pictures, drawn, beside = [], picks }: {
  id: string; file: string; doc: Record<string, unknown>; pictures: readonly string[];
  drawn?: { grammar: readonly string[]; app: readonly string[]; byHand: readonly string[] } | undefined; beside?: readonly string[];
  /** Where the picked and the drawn component differ, and the rows a part may name; undefined, with the reason in `unknown`, when they were not compared. */
  picks?: { differs: readonly string[]; rows: readonly string[]; unknown?: string } | undefined;
}): string {
  const names = (list: readonly string[]): string => (list.length === 0 ? 'none' : list.join(', '));
  const kind = SHAPE_KINDS.find((one) => one === doc['kind']) ?? 'block';
  const review = doc['review'] as unknown as Review;
  const before = review.rounds.at(-2)?.findings ?? [];
  const n = review.rounds.at(-1)?.n ?? 1;
  const declared = declaredFamily(file, pictures);
  const family = 'family' in declared ? declared.family : null;
  const asks = family === null ? [] : FAMILY_ASKS[family] ?? [];
  return [
    `# Review of ${id}, round ${String(n)}`,
    '',
    'You did not build this. Open every picture at full size, read the code under `source`, and compare both with `parts` and `shapes`. You find; you do not fix.',
    '',
    '## Read first',
    ...[...REVIEW_LAWS, ...(family === null ? [] : familyLaws(family))].map((law) => `- ${law}`),
    'family' in declared ? `The app is drawn in \`${declared.family}\`: read no other family's pages.` : `The app's Grammar is not known (${declared.unknown}), so this brief asks only what is true in every Grammar.`,
    '`starci contexts search <words>` finds a rule. What lint and the types already refuse is not yours to repeat; you look at what they cannot see.',
    '',
    '## Pictures',
    ...pictures.map((picture) => `- ${picture}`),
    ...(beside.length === 0 ? [] : ['', 'Reviewed neighbours, to compare the look with:', ...beside.map((picture) => `- ${picture}`)]),
    ...(drawn === undefined ? [] : ['', '## What the code draws with', `- Grammar: ${names(drawn.grammar)}`, `- App: ${names(drawn.app)}`, `- By hand: ${drawn.byHand.length === 0 ? 'nothing' : drawn.byHand.join('; ')}`]),
    ...(picks === undefined ? [] : ['', '## Picked and drawn, for question 5',
      ...(picks.unknown === undefined ? [] : [`Not compared: ${picks.unknown}. Find the rows yourself with \`starci contexts search <words>\`.`]),
      ...(picks.differs.length === 0 ? [] : ['Answer each line with a finding whose `law` is the row: `open` when the page is wrong, `kept` with `why` when the drawn one is right. The tool counts and suggests; you judge on the picture.', ...picks.differs.map((line) => `- ${line}`)]),
      ...(picks.rows.length === 0 ? [] : ['These agree; the part may write the row:', ...picks.rows.map((line) => `- ${line}`)]),
      ...(picks.unknown === undefined && picks.differs.length === 0 ? ['The tool saw no difference in what it could count; it counts little, so look yourself.'] : [])]),
    '',
    '## Think, in this order',
    'A wrong answer high up comes first in your findings and is settled before the ones below it.',
    ...REVIEW_STEPS.map(({ ask, look, law }, index) => `${String(index + 1)}. **${ask}** ${look} [${law}]`),
    '',
    `## And of this ${kind}`,
    ...REVIEW_ASKS[kind].map((ask) => `- ${ask}`),
    ...(family === null || asks.length === 0 ? [] : ['', `## And of \`${family}\` [contexts/grammars/${family}/look.md]`, ...asks.map((ask) => `- ${ask}`)]),
    ...(before.length === 0 ? [] : ['', '## What the round before found: check each again on the new pictures', ...before.map((finding) => `- ${finding.shape} [${finding.law}]: ${finding.says} (${finding.verdict}${finding.why === undefined ? '' : `, ${finding.why}`})`)]),
    '',
    '## Write',
    `In ${file}, fill \`findings\` of round ${String(n)}: one \`{ shape, law, says, root, verdict: open }\` per defect, worst first: \`law\` is the rule or component it breaks, \`says\` what is wrong and where, \`root\` where it is fixed: \`page\` (this page took the wrong part), \`grammar\` (every page that uses the part looks wrong the same way) or \`law\` (the rules were kept and it is still wrong); \`[]\` when you found nothing.`,
    'Something ugly or awkward that no law covers is not left out: add `{ picture: <shape>.<width>, says }` to `review.proposals`, a proposal for a law. It is no finding and holds nothing up.',
    'The builder then settles each: `fixed`, or `kept` with `why`; shoots again; and the next round is prepared with the same command. '
      + `Open after round ${String(MAX_REVIEW_ROUNDS)}: write \`review.escalate\`, the question for the owner.`,
    '',
    '## The record',
    stringifyYaml(Object.fromEntries(Object.entries(doc).filter(([key]) => key !== 'review'))).trimEnd(),
  ].join('\n');
}
