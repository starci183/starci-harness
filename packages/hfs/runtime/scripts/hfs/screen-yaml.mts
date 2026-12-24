// screen-yaml.mts - the one structured file of a gallery screen (contexts/media/screen-record/fields.yaml): `gallery/pages/<area>/<screen>/screen.yaml` replaces `explain.md`
// and `audit.json`. It holds the screen's identity (title, route, area, summary, code), the shot hashes, the sections (what each region shows and why), the options weighed
// (`considered`) and the UI audit (`audit`: builder, auditor, rounds of the ten lenses: seven core, three content). Pure functions: the validator (HFS_APP_GALLERY_SCREEN_INVALID, the document and its
// audit block alike), the reader that gives the older rules the explanation they already know, the skeleton and brief of `starci test ui-audit`, the new cycle of
// `starci test ui-audit-close`.
// The first pass is the baseline, later drift is evidence: a touched
// screen is judged until its audit first passes (2+ rounds, no lens open in the last, by an auditor who is not the builder); from then on its audit records `baseline` and nothing
// about it blocks or warns: shots or code drifted since, later cycles and their open lenses are the reference a later fix compares against.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { isPlainObject as plain } from '../../engine/plain-object.mjs';
import { parseYaml, stringifyYaml } from '../../engine/yaml.mjs';
import { EXPLAIN_FIELDS, hasOptionsSection, parseExplain, SHOT_WIDTHS, UNCLEAR_VALUE, type ExplainRegion, type Explanation } from './gallery-explain.mjs';

export const SCREEN_FILE = 'screen.yaml';
/** The schema a new screen.yaml is written in: every section names its place on the page (contexts/ui/structure/fold/part-place.yaml, contexts/ui/structure/fold/part-place.yaml). */
export const SCREEN_SCHEMA = 2;
/** The schema from before the places: still valid as it stands. */
export const LEGACY_SCREEN_SCHEMA = 1;
/** Where a region of the page stands (schema 2, contexts/ui/structure/fold/part-place.yaml): `frame` is the shell and the page's title block, `setting` a row with its value, `page` its own page or tab, `omitted` no longer drawn. */
export const PLACES = ['frame', 'open', 'setting', 'accordion', 'dialog', 'drawer', 'page', 'omitted'] as const;
export type Place = (typeof PLACES)[number];
/** The most sections a schema 2 document places `open`, unless it states a `workspace` (the budget of contexts/ui/structure/fold/part-place.yaml). */
export const MAX_OPEN = 4;
/**
 * The seven core lenses of the UI audit, in order, then the three content lenses (t195, contexts/ui/words/business-first.yaml): a round has all ten. A round written before the content lenses
 * existed carries the seven alone and stays valid; a round with any content lens carries all three. `starci test ui-audit` writes all ten.
 */
export const CORE_LENSES = ['order', 'layout', 'actionable', 'live', 'words', 'states', 'truth'] as const;
export const CONTENT_LENSES = ['business', 'hand-composed', 'tech-leak'] as const;
export const LENSES = [...CORE_LENSES, ...CONTENT_LENSES] as const;
export type Lens = (typeof LENSES)[number];
export const LENS_MEANING: Readonly<Record<Lens, string>> = Object.freeze({
  order: 'Content order: what the user needs first comes first.',
  layout: 'Arrangement first, and in words: does each region stand where contexts/ui/structure/fold/part-place.yaml puts it (`place` and `why` in screen.yaml); does the first view say what state this is, what to do now and what it is about; do words stand on the ground, a surface only round what is pressed or is an object (contexts/ui/structure/surface/bare-or-surface.yaml); is a long page really two jobs? Name the weakest region and its better place, or why there is none: a pass without that reading is no verdict. Only then the Grammar rules and the control checklist below (height 40, no wrapped label, overflow to the menu).',
  actionable: 'Every value shows how to change it.',
  live: 'Running, done, waiting and failed are visible with an icon and motion.',
  words: 'No mixed English or raw ids; one term per concept.',
  states: 'Empty, loading, error and no-permission states exist at 1440 and 390.',
  truth: 'The data is real, or marked "cần API".',
  business: 'Which of the 2-3 owner questions in screen.yaml does each region answer (results, what needs me, who), in plain Vietnamese? A summary showing run counts, trigger kinds, provider keys, raw codes or step chains fails (contexts/ui/words/business-first.yaml).',
  'hand-composed': 'Is a known situation (contexts/ui/pick) built from primitives instead of its Grammar component: a summary card from Text and Stack, a hand-drawn status circle, an avatar row with no AvatarGroup?',
  'tech-leak': 'Per the app audience (contexts/ui/words/audience.yaml): a business app shows no raw error or refusal code, English engine text, internal id or jargon outside a collapsed "Chi tiết kỹ thuật"; a technical app puts the human sentence first.',
});
/** The lenses a round carries: all ten, or the seven core ones for a round from before the content lenses. */
export const lensesOf = (lenses: Readonly<Record<string, unknown>> | undefined): readonly Lens[] => (lenses !== undefined && CONTENT_LENSES.some((lens) => lens in lenses) ? LENSES : CORE_LENSES);
/**
 * The layout lens's explicit checklist (a phone header wrapped a label and drew buttons under 40px because the audit read a scaled-down full-page shot). Each item is
 * checked on the full-resolution crops at 390 and 1440, never on the shrunk full-page shot, and answered in the layout notes.
 */
export const LAYOUT_CHECKLIST: readonly string[] = Object.freeze([
  'control height: every button, field and menu trigger is 40px tall wherever it stands, a list item, a toolbar and a header included (one control size: there is no sm control) - DNA-COMMON-ONE-CONTROL-SIZE, DNA-COMMON-CONTROLS-PHONE-40, DNA-COMMON-HEADER-CONTROLS-40',
  'no wrapped label: every button label, header action and link is on ONE line at 390 - DNA-COMMON-BUTTON-ONE-LINE, DNA-COMMON-HEADER-FIT-ONE-LINE',
  'overflow goes to the menu: a header with more actions than fit moves them into the three-line menu (TopBar fit), it never wraps, scrolls or runs off the edge - DNA-COMMON-HEADER-NO-OVERFLOW',
]);
export const VERDICTS = ['pass', 'fixed', 'open'] as const;
export type Verdict = (typeof VERDICTS)[number];
export const MIN_ROUNDS = 2;
export const MAX_ROUNDS = 4;

const KEBAB = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;
const SHA256 = /^[0-9a-f]{64}$/u;
/**
 * An exact instant with its zone. The writer's form is ISO `2026-11-21T03:20:37.425Z`; a screen.yaml another tool rewrote is read too: PyYAML loads an unquoted
 * timestamp as a datetime and dumps it back as `2026-11-21 03:20:37.425000+00:00` (a space for the T, microseconds, an offset for Z). That is still one instant
 * with its zone, so refusing it (HFS_APP_GALLERY_SCREEN_INVALID) failed a screen for its writer's style; a time with no zone stays refused, it names no instant.
 */
const INSTANT = /^(?<date>\d{4}-\d{2}-\d{2})[T ](?<time>\d{2}:\d{2}(?::\d{2}(?:\.(?<fraction>\d+))?)?)(?<zone>Z|[+-]\d{2}:\d{2})$/u;

/** The ISO `…T…Z` form of an audit timestamp (either form INSTANT reads), or null when it is no instant with its zone. Digits below the millisecond are dropped. */
export function isoInstant(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const groups = INSTANT.exec(value)?.groups;
  if (groups === undefined) return null;
  const fraction = groups['fraction'];
  const time = fraction === undefined ? groups['time'] ?? '' : (groups['time'] ?? '').replace(/\.\d+$/u, `.${fraction.slice(0, 3).padEnd(3, '0')}`);
  const date = new Date(`${groups['date'] ?? ''}T${time}${groups['zone'] ?? ''}`);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/** A copy of the screen value whose audit timestamps (each round's `at`, `baseline.at`) are in the ISO form: what `starci test ui-audit` and `cycle` write back. */
export function withIsoTimes(value: Record<string, unknown>): Record<string, unknown> {
  const next = structuredClone(value);
  const audit = next['audit'];
  if (!plain(audit)) return next;
  const fix = (holder: unknown): void => {
    if (!plain(holder)) return;
    const iso = isoInstant(holder['at']);
    if (iso !== null) holder['at'] = iso;
  };
  if (Array.isArray(audit['rounds'])) for (const round of audit['rounds']) fix(round);
  fix(audit['baseline']);
  return next;
}
/** The shot a state adds beside the two widths: `<state>-<width>`, e.g. `empty-1440`. */
const STATE_SHOT = /^[a-z0-9]+(?:-[a-z0-9]+)*-(?:1440|390)$/u;

export interface ShotRecord { file: string; sha256: string | null }
export interface Section { id: string; title: string; shows?: string; why: string; actions?: string[]; states?: Record<string, string | null>; needsApi?: string[]; law?: string; grammar?: string;
  /** Schema 2 (contexts/ui/structure/fold/part-place.yaml): where the region stands; `why` says why there. */
  place?: Place;
  /** What the closed row of a `setting` or `accordion` shows. */
  answer?: string;
  /** Where a `page` region lives now: a route or a gallery screen id. */
  to?: string;
  /** Wrong now or waiting on the reader: then the place is `open`. */
  urgent?: boolean;
  /** The ids of older sections this one replaces. */
  was?: string[];
}
export interface Considered { option: string; chosen: boolean; why: string }
export interface LensVerdict { verdict: Verdict; notes?: string }
export interface Round { n: number; at: string; lenses: Record<Lens, LensVerdict> }
/** The first pass of a screen's audit: when its rounds first closed with no lens open, and how many rounds that took. Set once, kept through later cycles. */
export interface Baseline { at: string; rounds: number }
export interface Audit { builder: { agent: string }; auditor: { agent: string }; rounds: Round[]; escalate: string | null; baseline?: Baseline }
export interface ScreenDoc {
  schema: number; screen: string; title: string; route: string; area: string; summary: string; code: string[];
  /** Schema 2: why the page is a working surface (an editor, a board, a chat, a canvas), which lifts the count of open sections. */
  workspace?: string;
  /** Schema 2: why the page's job is to be filled in (sign-up, checkout, create). */
  form?: string;
  shots: Record<string, ShotRecord>; sections: Section[]; considered: Considered[]; audit: Audit | null;
}

const text = (value: unknown): value is string => typeof value === 'string' && value.trim() !== '';
const strings = (value: unknown): value is string[] => Array.isArray(value) && value.every((item) => typeof item === 'string');

/** The problems of the audit block alone (part of HFS_APP_GALLERY_SCREEN_INVALID); empty for `null` (a screen not audited yet). */
export function auditProblems(audit: unknown): string[] {
  if (audit === null || audit === undefined) return [];
  if (!plain(audit)) return ['audit is neither null nor a mapping'];
  const problems: string[] = [];
  for (const side of ['builder', 'auditor'] as const) if (!plain(audit[side]) || !text((audit[side] as Record<string, unknown>)['agent'])) problems.push(`audit.${side}.agent is missing`);
  const rounds = audit['rounds'];
  if (!Array.isArray(rounds)) return [...problems, 'audit.rounds is not a list'];
  rounds.forEach((round, index) => {
    const at = `audit.rounds[${index}]`;
    if (!plain(round)) { problems.push(`${at} is not a mapping`); return; }
    if (round['n'] !== index + 1) problems.push(`${at}.n is ${JSON.stringify(round['n'])}, expected ${index + 1}`);
    if (isoInstant(round['at']) === null) problems.push(`${at}.at is not an ISO timestamp with its zone`);
    const lenses = round['lenses'];
    if (!plain(lenses)) { problems.push(`${at}.lenses is not a mapping`); return; }
    for (const key of Object.keys(lenses)) if (!(LENSES as readonly string[]).includes(key)) problems.push(`${at}.lenses.${key} is no lens (${LENSES.join(', ')})`);
    for (const lens of lensesOf(lenses)) {
      const entry = lenses[lens];
      if (!plain(entry)) { problems.push(`${at}.lenses.${lens} is missing: every round runs all ${LENSES.length} lenses (a round from before the content lenses runs the ${CORE_LENSES.length} core ones)`); continue; }
      const verdict = entry['verdict'];
      if (typeof verdict !== 'string' || !(VERDICTS as readonly string[]).includes(verdict)) problems.push(`${at}.lenses.${lens}.verdict is ${JSON.stringify(verdict)}, not pass, fixed or open`);
      else if (verdict !== 'pass' && !text(entry['notes'])) problems.push(`${at}.lenses.${lens} is ${verdict} with no notes: say what was found or changed`);
    }
  });
  if (audit['escalate'] !== null && audit['escalate'] !== undefined && !text(audit['escalate'])) problems.push('audit.escalate is neither null nor a text');
  const baseline = audit['baseline'];
  if (baseline !== undefined && (!plain(baseline) || isoInstant(baseline['at']) === null || typeof baseline['rounds'] !== 'number')) problems.push('audit.baseline is { at: <ISO timestamp with its zone>, rounds: <n> }, written by `starci test ui-audit` when the audit first passes');
  return problems;
}

const SECTION_KEYS: ReadonlySet<string> = new Set(['id', 'title', 'shows', 'why', 'actions', 'states', 'needsApi', 'law', 'grammar', 'place', 'answer', 'to', 'urgent', 'was']);
const ROUTE = /^\/\S*$/u;
const SCREEN_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*\/[a-z0-9]+(?:-[a-z0-9]+)*$/u;

/** The problems of one schema 2 section's place (contexts/ui/structure/fold/part-place.yaml). `at` names the section. */
function placeProblems(section: Record<string, unknown>, at: string): string[] {
  const problems: string[] = [];
  const place = section['place'];
  const placed = typeof place === 'string' && (PLACES as readonly string[]).includes(place);
  if (place === undefined) problems.push(`${at} has no place: ask the questions of contexts/ui/structure/fold/part-place.yaml in order and write one of ${PLACES.join(', ')}, with why it stands there`);
  else if (!placed) problems.push(`${at}.place is ${JSON.stringify(place)}: write one of ${PLACES.join(', ')} (contexts/ui/structure/fold/part-place.yaml)`);
  const answer = section['answer'];
  if ((place === 'setting' || place === 'accordion') && !text(answer)) problems.push(`${at}.answer is missing: a closed ${place} shows its value or answer, write the words it shows (contexts/ui/structure/fold/part-place.yaml)`);
  else if (answer !== undefined && !text(answer)) problems.push(`${at}.answer is not a text`);
  const to = section['to'];
  if (place === 'page' && to === undefined) problems.push(`${at}.to is missing: name the page that holds the region now, a route such as /customers or a gallery screen <area>/<screen> (contexts/ui/structure/fold/part-place.yaml)`);
  else if (to !== undefined && placed && place !== 'page' && place !== 'omitted') problems.push(`${at}.to belongs to place page or omitted: drop it, or place the region on its own page (contexts/ui/structure/fold/part-place.yaml)`);
  else if (to !== undefined && (typeof to !== 'string' || !(ROUTE.test(to) || SCREEN_ID.test(to)))) problems.push(`${at}.to is ${JSON.stringify(to)}: write a route starting with "/" or a gallery screen <area>/<screen> (contexts/ui/structure/fold/part-place.yaml)`);
  const urgent = section['urgent'];
  if (urgent !== undefined && typeof urgent !== 'boolean') problems.push(`${at}.urgent is not true: write urgent: true, or leave it out`);
  else if (urgent === true && placed && place !== 'open') problems.push(`${at} is urgent and its place is ${String(place)}: what is wrong now or waits on the reader is never folded or moved away, write place: open (contexts/ui/structure/fold/part-place.yaml)`);
  const was = section['was'];
  if (was !== undefined && !(Array.isArray(was) && was.every((old) => typeof old === 'string' && KEBAB.test(old)))) problems.push(`${at}.was is not a list of the ids of the older sections it replaces`);
  if (place === 'omitted' && Array.isArray(section['actions']) && section['actions'].length > 0) problems.push(`${at} is omitted and still has actions (${section['actions'].map((action) => `"${String(action)}"`).join(', ')}): move each action to the section that now holds it (contexts/ui/structure/fold/part-place.yaml)`);
  const unknown = Object.keys(section).filter((key) => !SECTION_KEYS.has(key));
  if (unknown.length > 0) problems.push(`${at} has the unknown key${unknown.length === 1 ? '' : 's'} ${unknown.join(', ')}: a section holds ${[...SECTION_KEYS].join(', ')}`);
  return problems;
}

/** The problems of a schema 2 document's `workspace`, `form` and count of open sections (contexts/ui/structure/fold/part-place.yaml). */
function budgetProblems(value: Record<string, unknown>, sections: readonly unknown[]): string[] {
  const problems: string[] = [];
  if ('workspace' in value && !text(value['workspace'])) problems.push('workspace is not a text: say why the page is a working surface (an editor, a board, a chat, a canvas), or leave it out (contexts/ui/structure/fold/part-place.yaml)');
  if ('form' in value && !text(value['form'])) problems.push('form is not a text: say why the page\'s job is to be filled in (sign-up, checkout, create), or leave it out (contexts/ui/structure/fold/part-place.yaml)');
  const open = sections.filter(plain).filter((section) => section['place'] === 'open').map((section) => String(section['id'] ?? '?'));
  if (open.length > MAX_OPEN && !text(value['workspace'])) problems.push(`has ${open.length} sections with place: open (${open.join(', ')}), at most ${MAX_OPEN}: make the others a setting, accordion, dialog, drawer, page or omitted, or write workspace: <reason> when the page is an editor, a board, a chat or a canvas (contexts/ui/structure/fold/part-place.yaml)`);
  return problems;
}

/** One region the base version had and the new version does not account for, with the actions it held. */
export interface LostRegion { id: string; actions: string[] }

/**
 * The regions of `base` a schema 2 `value` lost (HFS_APP_GALLERY_REGION_LOST): neither present by id nor named in the `was` of a section. A region the base already omitted may be
 * dropped. Empty while the new version is schema 1.
 */
export function lostRegions(base: Record<string, unknown> | null, value: Record<string, unknown> | null): LostRegion[] {
  if (base === null || value === null || value['schema'] !== SCREEN_SCHEMA) return [];
  const sectionsOf = (doc: Record<string, unknown>): Record<string, unknown>[] => (Array.isArray(doc['sections']) ? (doc['sections'] as unknown[]).filter(plain) : []);
  const kept = new Set(sectionsOf(value).flatMap((section) => [section['id'], ...(Array.isArray(section['was']) ? (section['was'] as unknown[]) : [])]));
  return sectionsOf(base)
    .filter((section) => typeof section['id'] === 'string' && section['place'] !== 'omitted' && !kept.has(section['id']))
    .map((section) => ({ id: section['id'] as string, actions: strings(section['actions']) ? section['actions'] : [] }));
}

/** The problems of the document outside the audit block (HFS_APP_GALLERY_SCREEN_INVALID). `id` is `<area>/<screen>` of the folder. */
export function docProblems(value: unknown, id: string): string[] {
  if (!plain(value)) return ['is not a mapping'];
  const problems: string[] = [];
  const placed = value['schema'] === SCREEN_SCHEMA;
  if (!placed && value['schema'] !== LEGACY_SCREEN_SCHEMA) problems.push(`schema is ${JSON.stringify(value['schema'])}, expected ${SCREEN_SCHEMA} (or ${LEGACY_SCREEN_SCHEMA}, a file from before the places)`);
  if (value['screen'] !== id) problems.push(`screen is ${JSON.stringify(value['screen'])}, the folder is ${id}`);
  const [area = ''] = id.split('/');
  for (const key of ['title', 'route', 'summary'] as const) if (!text(value[key])) problems.push(`${key} is missing`);
  if (value['area'] !== area) problems.push(`area is ${JSON.stringify(value['area'])}, the folder's is ${area}`);
  if (!strings(value['code'])) problems.push('code is not a list of source paths');
  const shots = value['shots'];
  if (!plain(shots)) problems.push('shots is not a mapping');
  else {
    for (const width of SHOT_WIDTHS) if (!plain(shots[width])) problems.push(`shots.${width} is missing`);
    for (const [key, shot] of Object.entries(shots)) {
      if (!(SHOT_WIDTHS as readonly string[]).includes(key) && !STATE_SHOT.test(key)) problems.push(`shots.${key} is no width (1440, 390) or state shot (<state>-<width>)`);
      if (!plain(shot)) continue;
      if (shot['file'] !== `${key}.png`) problems.push(`shots.${key}.file is ${JSON.stringify(shot['file'])}, expected ${key}.png`);
      const sha = shot['sha256'];
      if (sha !== null && (typeof sha !== 'string' || !SHA256.test(sha))) problems.push(`shots.${key}.sha256 is not a lowercase sha256 (or null before the first shot)`);
    }
  }
  const sections = value['sections'];
  if (!Array.isArray(sections) || sections.length === 0) problems.push('sections is empty: one section per region, top to bottom');
  else {
    const seen = new Set<string>();
    sections.forEach((section, index) => {
      const at = `sections[${index}]`;
      if (!plain(section)) { problems.push(`${at} is not a mapping`); return; }
      const sid = section['id'];
      if (typeof sid !== 'string' || !KEBAB.test(sid)) problems.push(`${at}.id is not a kebab-case id`);
      else if (seen.has(sid)) problems.push(`${at}.id "${sid}" repeats`);
      else seen.add(sid);
      for (const key of ['title', 'why'] as const) if (!text(section[key])) problems.push(`${at}.${key} is missing`);
      for (const key of ['shows', 'law', 'grammar'] as const) if (section[key] !== undefined && typeof section[key] !== 'string') problems.push(`${at}.${key} is not a text`);
      for (const key of ['actions', 'needsApi'] as const) if (section[key] !== undefined && !strings(section[key])) problems.push(`${at}.${key} is not a list of texts`);
      const states = section['states'];
      if (states !== undefined && (!plain(states) || Object.values(states).some((state) => state !== null && typeof state !== 'string'))) problems.push(`${at}.states maps a state to a text or null`);
      if (placed) problems.push(...placeProblems(section, typeof sid === 'string' ? `${at} (${sid})` : at));
    });
  }
  if (placed) problems.push(...budgetProblems(value, Array.isArray(sections) ? sections : []));
  const considered = value['considered'];
  if (!Array.isArray(considered)) problems.push('considered is not a list');
  else considered.forEach((entry, index) => { if (!plain(entry) || !text(entry['option']) || typeof entry['chosen'] !== 'boolean' || typeof entry['why'] !== 'string') problems.push(`considered[${index}] needs option, chosen (true or false) and why`); });
  if (!('audit' in value)) problems.push('audit is missing: null for a screen not audited yet (grandfathered)');
  if ('app' in value && !text(value['app'])) problems.push('app is not a front-end app name (the app that serves the route; omit it when one app does)');
  // the owner's questions the screen answers (contexts/ui/words/business-first.yaml, t195): two or three plain sentences, read by the business lens
  if ('questions' in value && !(strings(value['questions']) && (value['questions'] as string[]).length >= 2 && (value['questions'] as string[]).length <= 3 && (value['questions'] as string[]).every((question) => text(question)))) problems.push('questions is the 2 or 3 owner questions the screen answers, each a text (contexts/ui/words/business-first.yaml)');
  const known = new Set(['schema', 'screen', 'title', 'route', 'app', 'area', 'summary', 'questions', 'code', 'shots', 'sections', 'considered', 'audit', ...(placed ? ['workspace', 'form'] : [])]);
  const unknown = Object.keys(value).filter((key) => !known.has(key));
  if (unknown.length > 0) problems.push(`has the unknown key${unknown.length === 1 ? '' : 's'} ${unknown.join(', ')}`);
  return problems;
}

/** A screen.yaml text: the raw value, whether it parsed, and the document and audit problems. */
export interface ParsedScreen { value: Record<string, unknown> | null; parseError: string | null; doc: string[]; audit: string[] }

export function parseScreen(source: string, id: string): ParsedScreen {
  let value: unknown;
  try { value = parseYaml(source); } catch { return { value: null, parseError: 'is not valid YAML', doc: [], audit: [] }; }
  if (!plain(value)) return { value: null, parseError: 'is not a mapping', doc: [], audit: [] };
  return { value, parseError: null, doc: docProblems(value, id), audit: auditProblems(value['audit']) };
}

/** The sha256 of a file, or null when it is absent. */
export function sha256File(file: string): string | null {
  try { return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'); } catch { return null; }
}

/** The facts the UI audit judge reads about one touched screen. */
export interface AuditFacts {
  id: string;
  /** The raw screen.yaml value (null when absent or unparseable). */
  value: Record<string, unknown> | null;
  /** The shot hashes found on disk by key (`1440`, `390`); absent keys are not on this machine (a fresh checkout holds no PNG). */
  disk: Readonly<Record<string, string>>;
  /** Source or screen text changed since the base while screen.yaml did not. */
  unrecorded: boolean;
  /** The changed files that reach the screen (its own source first, then what its route imports): the first one and the count name the cause of a stale audit. */
  changed?: readonly string[];
}

export interface AuditFinding { code: string; message: string }
export const AUDIT_CODES = Object.freeze({
  missing: 'UI_AUDIT_MISSING', stale: 'UI_AUDIT_STALE', self: 'UI_AUDIT_SELF_REVIEW', few: 'UI_AUDIT_ROUNDS_FEW',
  open: 'UI_AUDIT_OPEN', owner: 'UI_AUDIT_NEEDS_OWNER', considered: 'UI_AUDIT_CONSIDERED_EMPTY',
});

/** The tracker code of a touched screen whose screen.yaml has no places yet. */
export const PLACE_MISSING = 'UI_PLACE_MISSING';

/** The to-do of one touched screen still in schema 1: its regions have no place (contexts/ui/structure/fold/part-place.yaml). Null for a schema 2 file, and for a screen with no readable screen.yaml. */
export function judgePlaces(id: string, value: Record<string, unknown> | null): AuditFinding | null {
  if (value === null || value['schema'] !== LEGACY_SCREEN_SCHEMA) return null;
  return { code: PLACE_MISSING, message: `the screen ${id} changed and its screen.yaml is schema ${LEGACY_SCREEN_SCHEMA}: write the place of each region (contexts/ui/structure/fold/part-place.yaml) and set schema: ${SCREEN_SCHEMA} (contexts/media/screen-record/when-used.yaml)` };
}

const norm = (agent: unknown): string => String(agent ?? '').trim().toLowerCase();

/** The changed file that causes a stale audit, with how many more reach the screen. */
export const causeOf = (changed: readonly string[] | undefined): string => (changed === undefined || changed.length === 0 ? '' : ` (changed: ${changed[0] as string}${changed.length > 1 ? ` and ${String(changed.length - 1)} more` : ''})`);

/** Whether an audit's current rounds pass: at least two, the last filled with no lens open, by an auditor who is not the builder. */
export function auditPasses(audit: Audit): boolean {
  const last = audit.rounds.at(-1);
  if (last === undefined || audit.rounds.length < MIN_ROUNDS || norm(audit.builder.agent) === norm(audit.auditor.agent)) return false;
  return lensesOf(last.lenses).every((lens) => last.lenses[lens].verdict !== 'open' && !last.lenses[lens].notes?.startsWith('auditor: fill this lens'));
}

/** Whether the screen has passed once: its audit records a baseline, or its current rounds pass (an audit that passed before `baseline` existed). */
export function hasBaseline(audit: Audit): boolean {
  return plain(audit.baseline) || auditPasses(audit);
}

/**
 * The UI audit verdict of one touched screen (contexts/media/screen-record/when-used.yaml): every finding with its code, empty when the audit stands. A screen with no audit is UI_AUDIT_MISSING; a screen whose
 * audit has passed once (its baseline) is never judged again; until then its first cycle is judged in full (stale shots or code, self-review, fewer than two rounds, open lenses,
 * open after round 4, nothing considered). A malformed audit block is HFS_APP_GALLERY_SCREEN_INVALID, reported for every screen by the gallery rule, not here.
 */
export function judgeAudit(facts: AuditFacts): AuditFinding[] {
  const { id, value } = facts;
  const folder = `the screen ${id}`;
  if (value === null || value['audit'] === null || value['audit'] === undefined) return [{ code: AUDIT_CODES.missing, message: `${folder} changed (its code, its screen.yaml or its shots) and has no audit: run \`starci test ui-audit ${id}\`, let an auditor agent other than the builder fill the rounds until they pass: the pass is its baseline (contexts/media/screen-record/when-used.yaml)` }];
  if (auditProblems(value['audit']).length > 0) return [];
  const audit = value['audit'] as unknown as Audit;
  // passed once: from now on its screen.yaml is the reference a later fix compares against, never a finding
  if (hasBaseline(audit)) return [];
  const findings: AuditFinding[] = [];
  const shots = (plain(value['shots']) ? value['shots'] : {}) as Record<string, ShotRecord | undefined>;
  for (const width of SHOT_WIDTHS) {
    const recorded = shots[width]?.sha256 ?? null;
    if (recorded === null) findings.push({ code: AUDIT_CODES.stale, message: `${folder} records no sha256 for its ${width} shot: shoot it and run \`starci test ui-audit ${id}\` to record it (contexts/media/screen-record/when-used.yaml)` });
    else if (facts.disk[width] !== undefined && facts.disk[width] !== recorded) findings.push({ code: AUDIT_CODES.stale, message: `${folder}: ${width}.png is not the shot its first cycle saw (sha256 ${facts.disk[width]?.slice(0, 12)}, recorded ${recorded.slice(0, 12)}): run \`starci test ui-audit ${id}\` for a round on the new shot (contexts/media/screen-record/when-used.yaml)` });
  }
  if (facts.unrecorded) findings.push({ code: AUDIT_CODES.stale, message: `${folder}: its code or text changed since the base and screen.yaml did not, and its first cycle has not passed${causeOf(facts.changed)}: run \`starci test ui-audit ${id}\` (contexts/media/screen-record/when-used.yaml)` });
  if (norm(audit.builder.agent) === norm(audit.auditor.agent)) findings.push({ code: AUDIT_CODES.self, message: `${folder}: the auditor (${audit.auditor.agent}) is the builder: another agent audits (contexts/media/screen-record/when-used.yaml)` });
  if (audit.rounds.length < MIN_ROUNDS) findings.push({ code: AUDIT_CODES.few, message: `${folder} has ${audit.rounds.length} audit round${audit.rounds.length === 1 ? '' : 's'}, at least ${MIN_ROUNDS}: round 1 finds, the fixes land, round 2 checks (contexts/media/screen-record/when-used.yaml)` });
  const last = audit.rounds.at(-1);
  const open = last === undefined ? [] : lensesOf(last.lenses).filter((lens) => last.lenses[lens].verdict === 'open');
  if (open.length > 0) {
    findings.push(audit.rounds.length >= MAX_ROUNDS
      ? { code: AUDIT_CODES.owner, message: `${folder} still has open lenses (${open.join(', ')}) after round ${MAX_ROUNDS} of its first cycle: fix and open the next cycle with \`starci test ui-audit-close ${id} --reason <why>\`, or the owner decides${audit.escalate === null ? ' (write audit.escalate)' : `: ${audit.escalate}`} (contexts/media/screen-record/when-used.yaml)` }
      : { code: AUDIT_CODES.open, message: `${folder} has open lenses in round ${audit.rounds.length} (${open.join(', ')}): fix them, shoot again and run another round until the first cycle passes (contexts/media/screen-record/when-used.yaml)` });
  }
  const considered = Array.isArray(value['considered']) ? value['considered'] : [];
  if (considered.length === 0) findings.push({ code: AUDIT_CODES.considered, message: `${folder} records no option considered: list each option weighed with why it was chosen or rejected (contexts/media/screen-record/when-used.yaml)` });
  return findings;
}

/** The explanation the explain.md rules know, built from a screen.yaml value: front matter, one region per section (`Vì sao` = why), the options section as a flag. */
export function explanationOfScreen(value: Record<string, unknown>): Explanation & { hasOptions: boolean } {
  const sections = Array.isArray(value['sections']) ? (value['sections'] as unknown[]).filter(plain) : [];
  const regions: ExplainRegion[] = sections.map((section) => {
    const fields: ExplainRegion['fields'] = {};
    const why = typeof section['why'] === 'string' ? section['why'].trim() : '';
    fields['Vì sao'] = why;
    if (typeof section['law'] === 'string') fields['Luật'] = section['law'];
    if (typeof section['grammar'] === 'string') fields['Grammar'] = section['grammar'];
    const problems: ExplainRegion['problems'] = [];
    if (why === '') problems.push({ kind: 'missing', field: 'Vì sao' });
    else if (UNCLEAR_VALUE.test(why)) problems.push({ kind: 'unclear', field: 'Vì sao' });
    return { name: String(section['title'] ?? section['id'] ?? ''), fields, problems };
  });
  const meta: Record<string, string> = {};
  for (const key of ['title', 'route', 'area', 'app'] as const) if (typeof value[key] === 'string') meta[key] = value[key];
  const considered = Array.isArray(value['considered']) ? value['considered'] : [];
  return { meta, intro: typeof value['summary'] === 'string' ? value['summary'] : '', regions, hasOptions: considered.length > 0 };
}

/** What a screen folder's description is: the screen.yaml when it exists, else the legacy explain.md. */
export interface ScreenSource { kind: 'yaml' | 'md'; file: string; explanation: Explanation; hasOptions: boolean; value: Record<string, unknown> | null }

/** Reads the description of the screen folder `folder` (app-root relative) through `read` (null when absent): screen.yaml first, explain.md while a screen is not migrated. */
export function screenSource(folder: string, read: (rel: string) => string | null): ScreenSource | null {
  const yaml = read(`${folder}/${SCREEN_FILE}`);
  if (yaml !== null) {
    let value: unknown = null;
    try { value = parseYaml(yaml); } catch { value = null; }
    const record = plain(value) ? value : null;
    const built = record === null ? { meta: {}, intro: '', regions: [], hasOptions: false } : explanationOfScreen(record);
    return { kind: 'yaml', file: `${folder}/${SCREEN_FILE}`, explanation: built, hasOptions: built.hasOptions, value: record };
  }
  const md = read(`${folder}/explain.md`);
  if (md === null) return null;
  return { kind: 'md', file: `${folder}/explain.md`, explanation: parseExplain(md), hasOptions: hasOptionsSection(md), value: null };
}

// ---- the skeleton and the brief of `starci test ui-audit`

const emptyLenses = (): Record<Lens, LensVerdict> => Object.fromEntries(LENSES.map((lens) => [lens, { verdict: 'open', notes: 'auditor: fill this lens (pass, fixed or open) with what you found' }])) as Record<Lens, LensVerdict>;

/** The screen value with the shot hashes taken now and the next round skeleton appended (or the first, with the builder named). Returns the new value and what it did. */
export function nextRound(value: Record<string, unknown>, { disk, builder, auditor, now }: { disk: Readonly<Record<string, string>>; builder?: string | undefined; auditor?: string | undefined; now: string }): { value: Record<string, unknown>; note: string } {
  const done = plain(value['audit']) && Array.isArray(value['audit']['rounds']) ? (value['audit']['rounds'] as Round[]) : [];
  const lastDone = done.at(-1);
  const waiting = lastDone !== undefined && plain(lastDone.lenses) && LENSES.some((lens) => lastDone.lenses[lens]?.notes?.startsWith('auditor: fill this lens'));
  // a closed cycle keeps the shots its last round judged: a reshoot after it opens a new cycle (`starci test ui-audit-close`), never inherits round 4's verdicts
  if (done.length >= MAX_ROUNDS && !waiting) return { value, note: `round ${MAX_ROUNDS} closed this cycle: nothing recorded; for a new look at the screen run \`starci test ui-audit-close <area>/<screen> --reason <why>\`` };
  // the rewrite normalises the timestamps it read: a PyYAML-written `2026-11-21 03:20:37.425000+00:00` goes back as `2026-11-21T03:20:37.425Z`
  const next = withIsoTimes(value);
  const shots = (plain(next['shots']) ? next['shots'] : {}) as Record<string, ShotRecord>;
  for (const width of SHOT_WIDTHS) shots[width] = { file: `${width}.png`, sha256: disk[width] ?? shots[width]?.sha256 ?? null };
  next['shots'] = shots;
  const audit = (plain(next['audit']) ? next['audit'] : { builder: { agent: builder ?? '' }, auditor: { agent: auditor ?? '' }, rounds: [], escalate: null }) as unknown as Audit;
  if (builder !== undefined) audit.builder = { agent: builder };
  if (auditor !== undefined) audit.auditor = { agent: auditor };
  const last = audit.rounds.at(-1);
  const pending = last !== undefined && lensesOf(last.lenses).some((lens) => last.lenses[lens].notes?.startsWith('auditor: fill this lens'));
  let note: string;
  // the first time the rounds pass, the pass is the screen's baseline: written once, kept by every later cycle
  if (!plain(audit.baseline) && auditPasses(audit) && last !== undefined) audit.baseline = { at: last.at, rounds: audit.rounds.length };
  if (pending) note = `round ${last?.n} is still waiting for the auditor; the shot hashes are updated`;
  else { audit.rounds.push({ n: audit.rounds.length + 1, at: now, lenses: emptyLenses() }); note = `round ${audit.rounds.length} prepared`; }
  next['audit'] = audit;
  return { value: next, note };
}

/**
 * The screen value with its audit closed into the record and a new cycle opened (`starci test ui-audit-close`): the closed cycle becomes one `considered` entry (chosen, with the
 * reason, its rounds, their dates, the last verdict of each lens, builder and auditor; the rounds themselves stay in git history) and `audit` starts empty again, so the next
 * `starci test ui-audit` prepares round 1. A screen with no audit has no cycle to close.
 */
export function nextCycle(read: Record<string, unknown>, { reason }: { reason: string }): { value: Record<string, unknown>; note: string } | { error: string } {
  // the cycle rewrites the file too: its kept baseline and the closed rounds it names carry the ISO form
  const value = withIsoTimes(read);
  if (!plain(value['audit'])) return { error: 'has no audit to close: run `starci test ui-audit` for its first round' };
  const audit = value['audit'] as unknown as Audit;
  const rounds = Array.isArray(audit.rounds) ? audit.rounds : [];
  if (rounds.length === 0) return { error: 'has an audit with no round: run `starci test ui-audit` instead' };
  const last = rounds.at(-1) as Round;
  const verdicts = lensesOf(last.lenses).map((lens) => `${lens} ${last.lenses?.[lens]?.verdict ?? '?'}`).join(', ');
  const next = structuredClone(value);
  const considered = Array.isArray(next['considered']) ? (next['considered'] as unknown[]) : [];
  considered.push({
    option: `Close the audit cycle and open a new one: ${reason}`,
    chosen: true,
    why: `The closed cycle ran ${rounds.length} round${rounds.length === 1 ? '' : 's'} (${rounds[0]?.at ?? '?'} to ${last.at}), builder ${audit.builder?.agent ?? '?'}, auditor ${audit.auditor?.agent ?? '?'}; its last round: ${verdicts}${audit.escalate ? `; escalated: ${audit.escalate}` : ''}. Its rounds are in git history.`,
  });
  next['considered'] = considered;
  const baseline = plain(audit.baseline) ? audit.baseline : auditPasses(audit) ? { at: last.at, rounds: rounds.length } : undefined;
  next['audit'] = { builder: { agent: audit.builder?.agent ?? '' }, auditor: { agent: audit.auditor?.agent ?? '' }, rounds: [], escalate: null, ...(baseline === undefined ? {} : { baseline }) };
  return { value: next, note: `cycle of ${rounds.length} round${rounds.length === 1 ? '' : 's'} closed into considered; run \`starci test ui-audit\` for round 1 of the new cycle` };
}

/** One line per region with its place, for the layout lens; a schema 1 screen has none to read. */
function placeLines(value: Record<string, unknown>): string[] {
  if (value['schema'] !== SCREEN_SCHEMA) return ['This screen.yaml is schema 1 and gives no place: say in the layout notes where each region should stand (frame, open, setting, accordion, dialog, drawer, page, omitted).'];
  const sections = Array.isArray(value['sections']) ? (value['sections'] as unknown[]).filter(plain) : [];
  return [
    ...(['workspace', 'form'] as const).filter((key) => text(value[key])).map((key) => `- ${key}: ${String(value[key])}`),
    ...sections.map((section) => `- ${String(section['id'])}: ${String(section['place'])}${section['urgent'] === true ? ', urgent' : ''}${text(section['answer']) ? `, the closed row shows "${section['answer']}"` : ''}${text(section['to']) ? `, at ${section['to']}` : ''}; why: ${String(section['why'])}`),
  ];
}

/** The brief an auditor agent reads: the shots to open at full size, the screen's own words, the ten lenses and the laws. */
export function auditBrief({ id, folder, value, shotPaths, cropPaths = [], laws }: { id: string; folder: string; value: Record<string, unknown>; shotPaths: readonly string[]; cropPaths?: readonly string[]; laws: readonly string[] }): string {
  const audit = plain(value['audit']) ? (value['audit'] as unknown as Audit) : null;
  return [
    `# UI audit brief: ${id}`,
    '',
    'You are the AUDITOR. You are a different agent from the builder (audit.builder.agent); you do not fix the screen alone and you never mark a lens pass you did not check on the shot.',
    '',
    '## Read first, at full size',
    ...(cropPaths.length === 0 ? [] : ['The CROPS first: the first viewport and the header region of each shot, cut at full resolution (never scaled). Judge the header and the first screen on these, not on the full-page shot, which a viewer shrinks to fit.', ...cropPaths.map((crop) => `- ${crop}`), 'Then the full shots:']),
    ...shotPaths.map((shot) => `- ${shot}`),
    `- ${folder}/${SCREEN_FILE}: the screen's identity, sections, the options considered and the audit you fill`,
    '',
    `## The ${LENSES.length} lenses (every round runs all of them; verdict pass | fixed | open, with notes)`,
    ...LENSES.map((lens, index) => `${index + 1}. ${lens}: ${LENS_MEANING[lens]}`),
    '',
    '## The layout lens checklist (answer each item in the layout notes, on the crops)',
    ...LAYOUT_CHECKLIST.map((item) => `- ${item}`),
    '',
    '## The place of each region (the layout lens reads every one, contexts/ui/structure/fold/part-place.yaml)',
    `Check on the shots that each region stands where its place says and that its why holds: what is wrong now or waiting on the reader is open, a closed row shows its answer, at most ${MAX_OPEN} regions are open unless the page is a workspace. A region on the shot that is not listed here is an open lens.`,
    ...placeLines(value),
    '',
    '## The loop',
    `Round 1 finds; the builder fixes what is open and shoots again; run \`starci test ui-audit ${id}\` for the next round. At least ${MIN_ROUNDS} rounds, at most ${MAX_ROUNDS} a cycle, until no lens is open. Still open after round ${MAX_ROUNDS}: set audit.escalate to "needs owner: <why>". The first pass is the screen's baseline; after it the rounds are evidence for the next fix, never a finding.`,
    'A lens you changed code for is "fixed" (notes: what changed), one that held is "pass", one still wrong is "open" (notes: what is wrong). Then fill audit.auditor.agent with your own id and `considered` with each option weighed and why it was chosen or rejected.',
    '',
    '## The laws to hold the screen to',
    ...laws.map((law) => `- ${law}`),
    '',
    '## The screen as its builder described it',
    stringifyYaml({ schema: value['schema'], title: value['title'], route: value['route'], ...('app' in value ? { app: value['app'] } : {}), summary: value['summary'], ...('questions' in value ? { questions: value['questions'] } : {}), ...('workspace' in value ? { workspace: value['workspace'] } : {}), ...('form' in value ? { form: value['form'] } : {}), code: value['code'], sections: value['sections'], considered: value['considered'] }).trimEnd(),
    '',
    audit === null ? 'No audit yet: this run wrote the skeleton.' : `Builder: ${audit.builder.agent || '(not named)'}; rounds so far: ${audit.rounds.length}.`,
  ].join('\n');
}

export { EXPLAIN_FIELDS, SHOT_WIDTHS, stringifyYaml };

/** The screen folders' shot hashes under `repoRoot` for a screen folder (app-root relative), by width key. */
export function shotsOnDisk(repoRoot: string, folder: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const width of SHOT_WIDTHS) { const sha = sha256File(path.join(repoRoot, ...folder.split('/'), `${width}.png`)); if (sha !== null) out[width] = sha; }
  return out;
}
