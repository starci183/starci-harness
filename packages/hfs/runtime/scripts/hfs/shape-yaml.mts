// shape-yaml.mts - the one record of the gallery (contexts/media/shape/record.yaml): `gallery/shapes/<kind>s/<Name>/shape.yaml` holds what a block, a page, a
// layout or an overlay is made of (`parts`, each written once), its shapes (which parts each one `has`), the options weighed (`considered`) and the review (`review`: the models that
// built and reviewed it, and per round the pictures it judged and what it found). Pure functions: the validator, the state of a review, the next round and the brief a reviewer reads,
// and the parts a new version lost. The harness never calls a model, and a review never refuses anything.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { isPlainObject as plain } from '../../engine/plain-object.mjs';
import { parseYaml } from '../../engine/yaml.mjs';
import { isoInstant, MAX_OPEN, PLACES } from './screen-yaml.mjs';

export const SHAPE_FILE = 'shape.yaml';
export const SHAPE_KINDS = Object.freeze(['block', 'page', 'layout', 'overlay'] as const);
export type ShapeKind = (typeof SHAPE_KINDS)[number];
/** The schema a record is written in. */
export const SHAPE_SCHEMA = 2;
/** The folder of the sample data a shape names, inside the gallery folder. */
export const DATA_DIR = 'data';
/** A finding is open until the builder settled it: `fixed`, or `kept` with the reason. */
export const REVIEW_VERDICTS = Object.freeze(['open', 'fixed', 'kept'] as const);
/** Where a finding is fixed: on the page, in the Grammar, in the rule (contexts/update/grammar/mend-finding.yaml, contexts/grammar/rule/change/finding.choose.root), or in the sample of `gallery/data` it was seen with. */
export const FINDING_ROOTS = Object.freeze(['page', 'grammar', 'law', 'sample'] as const);
/** What a reviewer writes of the pictures before opening the record. */
export const THINK_LINES = Object.freeze(['saw', 'job', 'beauty', 'better'] as const);
/** The reviewer's last word on a round. */
export const ROUND_VERDICTS = Object.freeze(['pass', 'fix', 'owner'] as const);
export const MAX_REVIEW_ROUNDS = 4;

/** The page that holds what a reviewer asks and in which order; the code repeats none of it. */
export const AUDIT_PAGE = 'contexts/ui/judge/order.yaml';

const KEBAB = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;
const DATA_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*(?:\/[a-z0-9]+(?:-[a-z0-9]+)*)*$/u;
const SHA256 = /^[0-9a-f]{64}$/u;
const NO_SHAPE = /(?:^|-)(?:loading|skeleton|error|failed|offline|not-found)$/u;
const AT = /^\/\S*$/u;
const PICTURE = /^[a-z0-9]+(?:-[a-z0-9]+)*\.(?:1440|390)$/u;
const WIDTHS = ['1440', '390'] as const;
/** A choice as a record names it (contexts/ui/think/cite-choice.yaml). Its form alone is judged: the package carries no `contexts/ui`, so whether the choice and its row exist is judged by `starci check shape-pick`. */
const CHOICE = /^[a-z0-9-]+\.choose\.[a-z0-9-]+:[a-z0-9-]+$/u;
/** The `pick` of a part no row fits; its `why` says so. */
const NO_ROW = 'none';
/**
 * `component` of a record is a hint that finds its folder; `component` of a part names what draws it, the one that carries its decision when it is made of several. `purpose` and, of each
 * part drawn here, `component` and `pick` are required. The rest of the thinking (`questions`, per part `not`, per shape `leads`) is read by people: any value is taken.
 */
const RECORD_KEYS = new Set(['schema', 'kind', 'title', 'area', 'source', 'with', 'component', 'select', 'app', 'at', 'data', 'purpose', 'questions', 'workspace', 'form', 'parts', 'shapes', 'considered', 'review']);
const PART_KEYS = new Set(['title', 'shows', 'why', 'actions', 'place', 'answer', 'to', 'urgent', 'was', 'component', 'pick', 'not']);
const SHAPE_KEYS = new Set(['title', 'has', 'leads', 'covers', 'loading', 'widths', 'at', 'data', 'select']);

const text = (value: unknown): value is string => typeof value === 'string' && value.trim() !== '';
const texts = (value: unknown): value is string[] => Array.isArray(value) && value.length > 0 && value.every(text);
const strange = (value: object, known: ReadonlySet<string>): string => Object.keys(value).filter((key) => !known.has(key)).join(', ');

/** What a record is checked against: whether a repository path, a sample of `gallery/data` and a gallery record exist. */
export interface RecordWorld {
  exists: (rel: string) => boolean;
  data: (name: string) => boolean;
}

/** `law` is absent when no rule covers the fault: it is a finding all the same. `weight` and `fix` are for people, and nothing here reads them. */
export interface Finding {
  shape: string; says: string; weight?: 'high' | 'medium' | 'low'; fix?: string; law?: string;
  /** Where it is fixed; left out, on the page. */
  root?: (typeof FINDING_ROOTS)[number]; verdict: (typeof REVIEW_VERDICTS)[number]; why?: string;
}
export type Think = Record<(typeof THINK_LINES)[number], string | null>;
export interface ReviewRound {
  n: number; at: string; shots: Record<string, string>;
  /** Absent on a round from before a reviewer wrote what it saw; a line is null until it is written. */
  think?: Think;
  /** null while the round waits for its reviewer. */
  findings: Finding[] | null;
  /** Written last. */
  verdict?: (typeof ROUND_VERDICTS)[number] | null;
}
/** Something ugly or awkward that no law covers, on the picture `<shape>.<width>` it was seen on: the owner decides whether it becomes a law. */
export interface Proposal { picture: string; says: string }
export interface Review { builder: string; reviewer: string; rounds: ReviewRound[]; escalate?: string; proposals?: Proposal[]; /** One line for each finding of the rounds that were closed when the review started again. */ earlier?: string[] }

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

/** The problems of one part; a page says where each part stands and why (contexts/ui/structure/fold/part-place.yaml). */
function partProblems(id: string, value: unknown, kind: ShapeKind): string[] {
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
  problems.push(...choiceProblems(at, value, kind));
  const place = value['place'];
  const isPlaced = typeof place === 'string' && (PLACES as readonly string[]).includes(place);
  if (place !== undefined && !isPlaced) problems.push(`${at}.place is ${JSON.stringify(place)}: write one of ${PLACES.join(', ')} (contexts/ui/structure/fold/part-place.yaml)`);
  if (kind === 'page' && place === undefined) problems.push(`${at} has no place: a page says where each part stands, one of ${PLACES.join(', ')} (contexts/ui/structure/fold/part-place.yaml)`);
  if (kind === 'page' && !text(value['why'])) problems.push(`${at} has no why: say why it stands there (contexts/ui/structure/fold/part-place.yaml)`);
  if ((place === 'setting' || place === 'accordion') && !text(value['answer'])) problems.push(`${at}.answer is missing: a closed ${place} shows its value (contexts/ui/structure/fold/part-place.yaml)`);
  if (place === 'page' && !text(value['to'])) problems.push(`${at}.to is missing: name the page that holds it now (contexts/ui/structure/fold/closed-row.yaml)`);
  if (value['urgent'] === true && isPlaced && place !== 'open') problems.push(`${at} is urgent and its place is ${place}: what waits on the reader is open (contexts/ui/structure/fold/part-place.yaml)`);
  if (place === 'omitted' && value['actions'] !== undefined) problems.push(`${at} is omitted and still has actions: move each to the part that holds it now (contexts/ui/structure/fold/part-place.yaml)`);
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
      if (open.length > MAX_OPEN && !text(doc['workspace'])) problems.push(`${at} has ${String(open.length)} open parts (${open.join(', ')}), at most ${String(MAX_OPEN)}: fold, move or omit the others, or write workspace: <reason> (contexts/ui/structure/fold/open-regions.yaml)`);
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

/** What the reviewer has not written yet in a round that has `think`; a value of another type or an unknown word is not written. Empty for a finished round. */
export function unwritten(round: Readonly<Record<string, unknown>>): string[] {
  const think = plain(round['think']) ? round['think'] : {};
  return [...THINK_LINES.filter((line) => !text(think[line])), ...(Array.isArray(round['findings']) ? [] : ['findings']), ...((ROUND_VERDICTS as readonly unknown[]).includes(round['verdict']) ? [] : ['verdict'])];
}
/** Whether a round is from before a reviewer wrote what it saw. */
const isOldRound = (round: Readonly<Record<string, unknown>>): boolean => round['think'] === undefined;

/** The problems of the review; empty for `null` (not reviewed yet). A last round that is half written waits for its reviewer: what it holds is not judged yet. */
export function reviewProblems(review: unknown, shapes: Readonly<Record<string, unknown>>): string[] {
  if (review === null || review === undefined) return [];
  if (!plain(review)) return ['review is neither null nor a map'];
  const problems: string[] = [];
  const extra = strange(review, new Set(['builder', 'reviewer', 'rounds', 'escalate', 'proposals', 'earlier']));
  if (extra !== '') problems.push(`review has unknown keys ${extra}`);
  for (const side of ['builder', 'reviewer'] as const) if (!text(review[side])) problems.push(`review.${side} is not the model that did it, such as claude-opus-5-6`);
  if (review['escalate'] !== undefined && !text(review['escalate'])) problems.push('review.escalate is not the question for the owner');
  const proposals = review['proposals'];
  if (proposals !== undefined && !(Array.isArray(proposals) && proposals.every((one) => plain(one) && strange(one, new Set(['picture', 'says'])) === '' && text(one['picture']) && PICTURE.test(one['picture']) && text(one['says'])))) problems.push('review.proposals is not a list of { picture: <shape>.<width>, says }');
  if (review['earlier'] !== undefined && !texts(review['earlier'])) problems.push('review.earlier is not a list of the findings of the closed rounds, a text each');
  const rounds = review['rounds'];
  if (!Array.isArray(rounds) || rounds.length === 0) return [...problems, 'review.rounds is empty: review is null until its first round'];
  for (const [index, round] of rounds.entries()) {
    const at = `review.rounds[${String(index)}]`;
    if (!plain(round)) { problems.push(`${at} is not a map`); continue; }
    if (round['n'] !== index + 1) problems.push(`${at}.n is ${JSON.stringify(round['n'])}, expected ${String(index + 1)}`);
    if (isoInstant(round['at']) === null) problems.push(`${at}.at is not an ISO timestamp with its zone`);
    const shots = round['shots'];
    if (!plain(shots) || Object.values(shots).some((sha) => typeof sha !== 'string' || !SHA256.test(sha))) problems.push(`${at}.shots is not a map of a picture (<shape>.<width>) to its sha256`);
    if (index === rounds.length - 1 && !isOldRound(round) && unwritten(round).length > 0) continue;
    const findings = round['findings'];
    if (findings === null) {
      if (index < rounds.length - 1) problems.push(`${at}.findings is empty and a later round stands: only the last round waits for its reviewer`);
      continue;
    }
    if (!Array.isArray(findings)) { problems.push(`${at}.findings is not a list ([] when the reviewer found nothing, null while the round waits)`); continue; }
    for (const [row, finding] of findings.entries()) {
      const here = `${at}.findings[${String(row)}]`;
      if (!plain(finding) || !text(finding['shape']) || !text(finding['says'])) { problems.push(`${here} needs shape and says`); continue; }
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

/** Whether any picture stands in the folder of a record. */
export function isPictured(dir: string): boolean {
  try { return fs.readdirSync(dir).some((name) => name.endsWith('.png')); } catch { return false; }
}

/** Whether a record is written before its code: a folder or file it is drawn by does not exist yet, and it has neither a picture nor a review. */
export function isPlanned(doc: Record<string, unknown>, world: RecordWorld, hasPictures: boolean): boolean {
  return !hasPictures && doc['review'] === null && [doc['source'], ...(texts(doc['with']) ? doc['with'] : [])].some((one) => text(one) && !world.exists(one));
}

/** The problems of a record of `kind`; empty when it is well formed. A record that is planned may name code that is not there yet. */
export function recordProblems(doc: Record<string, unknown>, kind: ShapeKind, world: RecordWorld, hasPictures = true): string[] {
  const problems: string[] = [];
  const planned = isPlanned(doc, world, hasPictures);
  const extra = strange(doc, RECORD_KEYS);
  if (extra !== '') problems.push(`has unknown keys ${extra}`);
  if (doc['kind'] !== kind) problems.push(`needs kind: ${kind}, the kind of its folder`);
  if (!text(doc['title'])) problems.push('needs a title');
  if (!text(doc['purpose'])) problems.push('needs purpose: one sentence on what it is for and who comes to it, written before the code (contexts/media/shape/record.yaml)');
  if (!text(doc['area']) || !KEBAB.test(doc['area'])) problems.push('needs area, the part of the product it belongs to, in kebab case');
  if (!text(doc['source']) || (!planned && !world.exists(doc['source']))) problems.push(`needs source, the folder or file that draws it${text(doc['source']) ? ` (${doc['source']} does not exist)` : ''}`);
  if (doc['with'] !== undefined && !texts(doc['with'])) problems.push('with is not a list of the folders drawn as parts of it');
  else if (!planned) for (const part of (doc['with'] ?? []) as string[]) if (!world.exists(part)) problems.push(`with names ${part}, which does not exist`);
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
  else for (const [id, part] of Object.entries(parts)) problems.push(...partProblems(id, part, kind));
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

/** The parts of `base` a `now` no longer accounts for, with the actions they held: neither there by id nor named in the `was` of a part. */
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

export type ReviewState = 'none' | 'waiting' | 'open' | 'needs-owner' | 'stale' | 'no-picture' | 'ok';

/**
 * Where the review of a record stands, read from its last round: `none` (never reviewed), `waiting` (the reviewer has not written all of it, or its findings are answered and it looks again),
 * `needs-owner` (the reviewer asks the owner, or a finding is open after round four), `open` (a finding is not settled), `stale` (the round is from before a reviewer wrote what it saw, it
 * never judged one of the shapes, or a picture on this machine is not the one it judged), `no-picture` (it passed, but a picture it judged is not on this machine, as in a fresh worktree, so nothing here says
 * the review still holds), or `ok`, which only the reviewer's own `pass` on the very pictures of this machine gives.
 */
export function reviewState(doc: Record<string, unknown>, disk: Readonly<Record<string, string>>): { state: ReviewState; detail: string } {
  const review = doc['review'];
  const last: unknown = plain(review) && Array.isArray(review['rounds']) ? review['rounds'].at(-1) : undefined;
  if (!plain(review) || !plain(last)) return { state: 'none', detail: 'not reviewed yet' };
  const round = `round ${String(last['n'])}`;
  const isOld = isOldRound(last);
  const missing = unwritten(last);
  if (!isOld && missing.length > 0) return { state: 'waiting', detail: `${round} waits for ${missing.join(', ')}` };
  if (!Array.isArray(last['findings'])) return { state: 'waiting', detail: `${round} waits for its reviewer` };
  if (!isOld && last['verdict'] === 'owner') return { state: 'needs-owner', detail: `${round} asks the owner` };
  const open = last['findings'].filter((finding) => plain(finding) && finding['verdict'] === 'open').length;
  if (open > 0) return Number(last['n']) >= MAX_REVIEW_ROUNDS ? { state: 'needs-owner', detail: `${String(open)} open after ${round}` } : { state: 'open', detail: `${round}: ${String(open)} open` };
  if (isOld) return { state: 'stale', detail: 'reviewed before an audit wrote what it saw' };
  if (last['verdict'] === 'fix') return { state: 'waiting', detail: `${round} is answered: look again` };
  const shots = plain(last['shots']) ? last['shots'] : {};
  const unseen = shotKeys(doc).filter((key) => shots[key] === undefined);
  if (unseen.length > 0) return { state: 'stale', detail: `${round} never judged ${unseen.slice(0, 4).join(', ')}${unseen.length > 4 ? `, and ${String(unseen.length - 4)} more` : ''}` };
  const changed = Object.entries(disk).filter(([key, sha]) => shots[key] !== sha).map(([key]) => key);
  if (changed.length > 0) return { state: 'stale', detail: `not the picture ${round} judged: ${changed.slice(0, 4).join(', ')}${changed.length > 4 ? `, and ${String(changed.length - 4)} more` : ''}` };
  const absent = shotKeys(doc).filter((key) => disk[key] === undefined);
  if (absent.length > 0) return { state: 'no-picture', detail: `no picture here of ${absent.slice(0, 4).join(', ')}${absent.length > 4 ? `, and ${String(absent.length - 4)} more` : ''}: shoot it, and the hashes of ${round} say whether it is the one judged` };
  const count = (review['rounds'] as unknown[]).length;
  return { state: 'ok', detail: `${String(count)} round${count === 1 ? '' : 's'}, reviewed by ${String(review['reviewer'])}` };
}

/** Whether the builder or the owner has to act before anyone looks at the pictures again; an old review is looked at again whatever it left open. */
export function isAnswerDue(doc: Record<string, unknown>): boolean {
  const rounds = (doc['review'] as Review | null | undefined)?.rounds;
  const last = Array.isArray(rounds) ? rounds.at(-1) : undefined;
  return last?.think !== undefined && ['open', 'needs-owner'].includes(reviewState(doc, {}).state);
}

/** One finding as a line. */
const findingLine = ({ shape, law, says, verdict, why }: Finding): string => `${shape}${text(law) ? ` [${law}]` : ''}: ${says} (${verdict}${text(why) ? `, ${why}` : ''})`;

/** Closes every round and keeps each of its findings as a line under `earlier`; the pictures they judged stay in git history. */
function closeRounds(review: Review): void {
  const lines = review.rounds.flatMap(({ n, at, findings }) => (findings ?? []).map((finding) => `${at.slice(0, 10)} round ${String(n)}, ${findingLine(finding)}`));
  if (lines.length > 0) review.earlier = [...(review.earlier ?? []), ...lines];
  review.rounds = [];
}

const EMPTY_THINK: Think = Object.freeze({ saw: null, job: null, beauty: null, better: null });

/** The record with its next review round prepared: the pictures taken now, and its lines `null` for the reviewer to write. */
export function nextReview(doc: Record<string, unknown>, { disk, builder, reviewer, now }: { disk: Readonly<Record<string, string>>; builder?: string | undefined; reviewer?: string | undefined; now: string }): { value: Record<string, unknown>; note: string } | { error: string } {
  const missing = shotKeys(doc).filter((key) => disk[key] === undefined);
  if (missing.length > 0) return { error: `has no picture ${missing.slice(0, 6).map((key) => `${key}.png`).join(', ')}${missing.length > 6 ? ` and ${String(missing.length - 6)} more` : ''}: shoot it with \`starci test shoot\` first` };
  const value = structuredClone(doc);
  const review = (plain(value['review']) ? value['review'] : { builder: '', reviewer: '', rounds: [] }) as unknown as Review;
  if (builder !== undefined) review.builder = builder;
  if (reviewer !== undefined) review.reviewer = reviewer;
  if (!text(review.builder) || !text(review.reviewer)) return { error: 'needs --builder <model> and --reviewer <model> for its first round' };
  const last = review.rounds.at(-1);
  value['review'] = review;
  if (last !== undefined && !isOldRound({ ...last }) && unwritten({ ...last }).length > 0) {
    last.shots = { ...disk };
    if (plain(last.think)) last.think = { ...EMPTY_THINK, ...last.think };
    last.findings ??= null;
    last.verdict ??= null;
    return { value, note: `round ${String(last.n)} still waits for its reviewer; its pictures are the ones on this machine now` };
  }
  const isOld = last !== undefined && isOldRound({ ...last });
  if (!isOld && last !== undefined && last.n >= MAX_REVIEW_ROUNDS && last.findings?.some((finding) => finding.verdict === 'open') === true) return { error: `is still open after round ${String(last.n)}: write review.escalate with the question for the owner` };
  // a review from before a reviewer wrote what it saw, and one settled after its fourth round and changed since, start again
  if (isOld || (last !== undefined && last.n >= MAX_REVIEW_ROUNDS)) closeRounds(review);
  const n = review.rounds.length + 1;
  review.rounds.push({ n, at: now, shots: { ...disk }, think: { ...EMPTY_THINK }, findings: null, verdict: null });
  return { value, note: `round ${String(n)} prepared` };
}

/** What a reviewer is handed: the page that holds the questions, the pictures, what the round before found, and last the path of the record, whose text would tell it what to see. */
export function reviewBrief({ id, file, doc, pictures, beside }: { id: string; file: string; doc: Record<string, unknown>; pictures: readonly string[]; /** The pictures of the other records seen at the same address. */ beside: readonly string[] }): string {
  const { rounds } = doc['review'] as unknown as Review;
  const n = rounds.at(-1)?.n ?? 1;
  const before = rounds.at(-2)?.findings ?? [];
  return [
    `# Review of ${id}, round ${String(n)}`,
    '',
    `Read \`${AUDIT_PAGE}\` first and follow it. You did not build this; you find, you do not fix.`,
    '',
    '## Pictures',
    ...pictures.map((picture) => `- ${picture}`),
    ...(beside.length === 0 ? [] : ['', '## Seen at the same address', ...beside.map((picture) => `- ${picture}`)]),
    ...(before.length === 0 ? [] : ['', '## What the round before found: check each again on the new pictures', ...before.map((finding) => `- ${findingLine(finding)}`)]),
    '',
    '## The record',
    `${file}: open it at question 7, and write round ${String(n)} there.`,
  ].join('\n');
}
