// brand-prompt.mts - a picture's prompt from its two sheets (contexts/media/brand/base-fields.yaml): a base of the brand folder, then one shot. The base is `{ version, text }`, a block written
// by hand, or `{ version, medium, line, colour, ... }`, the art direction field by field, rendered here to its block in one fixed order. `brand-invalid` (rules/brand.mts) and `starci app draw`
// (emit/brand-draw.mts) read this one module, so the prompt a picture is drawn from and the prompt the check expects never differ. Pure: no disk, no process.
import { isPlainObject as plain } from '../../engine/plain-object.mjs';

/** One reference picture: its file in the brand folder, what it is there for, and how closely it is kept. */
export interface BrandReference { file: string; use: string; keep: 'strict' | 'loose' }
/** A base read: its version, the block every prompt of it starts with, the pictures sent beside it and what is never drawn. `plain` when the block is the author's own `text`. */
export interface BrandBase { version: number; text: string; plain: boolean; references: BrandReference[]; negative: string[]; margin: number | null }
/** One picture's own sheet, `shots/<name>.yaml`. */
export interface Shot { base: string; subject: string; block: string; ratio: string | null; negative: string[]; key: string | null; at: string | null; width: number | null; margin: number | null }

type Fields = Record<string, unknown>;

/** The direction fields that are one text each, in the order the prompt says them. */
const DIRECTION = ['medium', 'line', 'colour', 'texture', 'light', 'shape'] as const;
const BASE_FIELDS: readonly string[] = ['version', 'text', ...DIRECTION, 'characters', 'references', 'negative', 'margin'];
const SHOT_FIELDS: readonly string[] = ['base', 'subject', 'story', 'composition', 'camera', 'pose', 'expression', 'setting', 'light', 'empty_space', 'negative', 'ratio', 'place', 'margin'];
const PLACE_FIELDS: readonly string[] = ['key', 'at', 'sizes'];
/** A picture of the brand's own references folder: no way out of it. */
const REFERENCE_FILE = /^references\/(?:[\w-][\w.-]*\/)*[\w-][\w.-]*\.(?:png|jpe?g|webp)$/u;
/** A staticsKey without its extension: an area folder, then kebab-case names (contexts/media/statics/key.yaml). */
const KEY = /^[a-z0-9]+(?:-[a-z0-9]+)*(?:\/[a-z0-9]+(?:-[a-z0-9]+)*)+$/u;
const RATIO = /^[1-9]\d*:[1-9]\d*$/u;

/** Whitespace folded, so a wrapped YAML block and a one-line prompt compare and read the same. */
export const folded = (text: string): string => text.replace(/\s+/gu, ' ').trim();
const isText = (value: unknown): value is string => typeof value === 'string' && folded(value) !== '';
/** A margin in percent of the shorter side, 0 to 40; undefined when it is left out, null when it is anything else. No prompt says it: `starci app draw` measures it in the picture. */
const marginOf = (value: unknown): number | null | undefined => (value === undefined ? undefined : typeof value === 'number' && value >= 0 && value <= 40 ? value : null);
const NO_MARGIN = 'has a `margin` that is not a number from 0 to 40, the percent of the shorter side left empty on each side';
const unknownOf = (fields: Fields, known: readonly string[]): string[] => Object.keys(fields).filter((key) => !known.includes(key));

/** A list of texts, empty when it is left out; null when it is anything else. */
function texts(value: unknown): string[] | null {
  if (value === undefined) return [];
  return Array.isArray(value) && value.every(isText) ? value.map(folded) : null;
}

/** `LABEL: text`, or one indented line per name when the value says a text for each character; null when it is neither. */
function said(label: string, value: unknown): string | null {
  if (isText(value)) return `${label}: ${folded(value)}`;
  if (!plain(value)) return null;
  const rows = Object.entries(value as Fields);
  return rows.length > 0 && rows.every(([, text]) => isText(text)) ? [`${label}:`, ...rows.map(([name, text]) => `  ${name}: ${folded(text as string)}`)].join('\n') : null;
}

function referencesOf(value: unknown): BrandReference[] | null {
  if (value === undefined) return [];
  if (!Array.isArray(value)) return null;
  const out: BrandReference[] = [];
  for (const entry of value) {
    if (!plain(entry)) return null;
    const { file, use, keep = 'strict' } = entry as Fields;
    if (typeof file !== 'string' || !REFERENCE_FILE.test(file) || !isText(use) || (keep !== 'strict' && keep !== 'loose')) return null;
    out.push({ file, use: folded(use), keep });
  }
  return out;
}

/** The art direction of `fields` as its block, or the field that is not of its form. */
function directionOf(fields: Fields): { base: Omit<BrandBase, 'version' | 'margin'> } | { problem: string } {
  const lines: string[] = [];
  if (!isText(fields['medium'])) return { problem: 'has neither a `text` nor a `medium` that is a text' };
  for (const field of DIRECTION) {
    if (fields[field] === undefined) continue;
    if (!isText(fields[field])) return { problem: `has a \`${field}\` that is not a text` };
    lines.push(`${field.toUpperCase()}: ${folded(fields[field])}`);
  }
  if (fields['characters'] !== undefined) {
    const characters = said('CHARACTERS, each drawn only when the subject names it', fields['characters']);
    if (characters === null) return { problem: 'has `characters` that are not a text for each name' };
    lines.push(characters);
  }
  const references = referencesOf(fields['references']);
  if (references === null) return { problem: 'has `references` that are not a list of `{ file: references/<name>.<png|jpg|webp>, use: <text>, keep: strict | loose }`' };
  if (references.length > 0) lines.push(['REFERENCES:', ...references.map(({ use, keep }, index) => `  image ${String(index + 1)} (${keep}): ${use}`)].join('\n'));
  const negative = texts(fields['negative']);
  if (negative === null) return { problem: 'has a `negative` that is not a list of texts' };
  if (negative.length > 0) lines.push(`NEVER DRAW: ${negative.join(', ')}`);
  return { base: { text: lines.join('\n'), plain: false, references, negative } };
}

/** A base (`basePrompt` of illustration.yaml, or one of media.yaml `bases`), or what is wrong with it. A `text` makes it the plain form, and only the version is read beside it. */
export function readBase(fields: Fields): { base: BrandBase; problem: null } | { base: null; problem: string } {
  const { version, text } = fields;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) return { base: null, problem: `has a version of ${JSON.stringify(version)}, not a positive integer` };
  const margin = marginOf(fields['margin']);
  if (margin === null) return { base: null, problem: NO_MARGIN };
  if (text !== undefined) return isText(text) ? { base: { version, text, plain: true, references: [], negative: [], margin: margin ?? null }, problem: null } : { base: null, problem: 'has an empty text' };
  const direction = directionOf(fields);
  return 'problem' in direction ? { base: null, problem: direction.problem } : { base: { version, ...direction.base, margin: margin ?? null }, problem: null };
}

/** What the check lets pass and a drawing would silently leave out: a field nobody reads, or a direction beside a `text`. */
export function unreadOfBase(fields: Fields): string[] {
  const unknown = unknownOf(fields, BASE_FIELDS);
  return fields['text'] === undefined ? unknown : [...unknown, ...BASE_FIELDS.filter((field) => field !== 'version' && field !== 'text' && field !== 'margin' && fields[field] !== undefined)];
}

/** The `place` of a shot: a text (where it stands), or its `key` under statics/, `at` (where it stands) and `sizes` (the width it is shown at, by viewport; `width` is the largest); null when it is neither. */
function placeOf(value: unknown): { key: string | null; at: string | null; width: number | null } | null {
  if (value === undefined) return { key: null, at: null, width: null };
  if (isText(value)) return { key: null, at: folded(value), width: null };
  if (!plain(value)) return null;
  const { key, at } = value as Fields;
  if (unknownOf(value as Fields, PLACE_FIELDS).length > 0 || (key !== undefined && (typeof key !== 'string' || !KEY.test(key))) || (at !== undefined && !isText(at))) return null;
  const { sizes } = value as Fields;
  const widths = plain(sizes) ? Object.values(sizes as Fields).filter((size): size is number => typeof size === 'number' && size > 0) : [];
  return { key: key ?? null, at: at === undefined ? null : folded(at), width: widths.length > 0 ? Math.max(...widths) : null };
}

/** A shot read from its YAML, or what is wrong with it. Only `subject` is a must; `block` is what follows the base in the prompt. */
export function readShot(doc: unknown): { shot: Shot; problem: null } | { shot: null; problem: string } {
  const wrong = (problem: string): { shot: null; problem: string } => ({ shot: null, problem });
  if (!plain(doc)) return wrong('is not a YAML object');
  const fields = doc as Fields;
  const unknown = unknownOf(fields, SHOT_FIELDS);
  if (unknown.length > 0) return wrong(`has ${unknown.map((key) => `\`${key}\``).join(', ')}, which no picture is drawn from (known: ${SHOT_FIELDS.join(', ')})`);
  if (!isText(fields['subject'])) return wrong('has no `subject`');
  const base = fields['base'] ?? 'illustration';
  if (typeof base !== 'string') return wrong('has a `base` that is not a name');
  const ratio = fields['ratio'] ?? null;
  if (ratio !== null && (typeof ratio !== 'string' || !RATIO.test(ratio))) return wrong('has a `ratio` that is not `"<width>:<height>"` in quotes');
  const negative = texts(fields['negative']);
  if (negative === null) return wrong('has a `negative` that is not a list of texts');
  const place = placeOf(fields['place']);
  if (place === null) return wrong('has a `place` that is neither a text nor `{ key: <area>/<kebab-name>, at: <text>, sizes }`');
  const margin = marginOf(fields['margin']);
  if (margin === null) return wrong(NO_MARGIN);
  const lines: string[] = [];
  for (const [field, label] of [['subject', 'SUBJECT'], ['story', 'STORY'], ['composition', 'COMPOSITION'], ['camera', 'CAMERA'], ['pose', 'POSE'], ['expression', 'EXPRESSION'], ['setting', 'SETTING'], ['light', 'LIGHT OF THIS PICTURE'], ['empty_space', 'EMPTY SPACE']] as const) {
    if (fields[field] === undefined) continue;
    const line = field === 'pose' || field === 'expression' || isText(fields[field]) ? said(label, fields[field]) : null;
    if (line === null) return wrong(`has a \`${field}\` that is not a text${field === 'pose' || field === 'expression' ? ' or a text for each character; inside `{ }` a comma starts the next entry, so a text that holds one stands in quotes' : ''}`);
    lines.push(line);
  }
  if (negative.length > 0) lines.push(`NEVER DRAW IN THIS PICTURE: ${negative.join(', ')}`);
  const subject = folded(fields['subject']);
  return { shot: { base, subject, block: lines.join('\n'), ratio, negative, ...place, margin: margin ?? null }, problem: null };
}

/**
 * The whole prompt: the base's block, a blank line, the shot. `ratio` is the sheet's own, said when the shot gives none. A plain base with a shot that says
 * only its subject is the text and the subject, with nothing named between them.
 */
export function promptOf(base: BrandBase, shot: Shot, ratio: string | null = null): string {
  const text = base.text.trim();
  if (base.plain && shot.ratio === null && shot.block === `SUBJECT: ${shot.subject}`) return `${text}\n\n${shot.subject}`;
  const said = shot.ratio ?? (base.plain ? null : ratio);
  return `${text}\n\n${shot.block}${said === null ? '' : `\nRATIO: ${said}`}`;
}

/** The colours (`#RRGGBB`) a YAML source loses: ` #` starts a comment, so an unquoted colour cuts its own line off. A line whose first comment starts with a colour that no value holds. */
export function lostColours(source: string, doc: unknown): string[] {
  const kept = JSON.stringify(doc) ?? '';
  const cut = source.split(/\r?\n/u).map((line) => /(?:^|\s)#.*$/u.exec(line)?.[0].trimStart().match(/^#[0-9a-f]{6}\b/iu)?.[0]);
  return [...new Set(cut.filter((colour): colour is string => colour !== undefined && !kept.includes(colour)))];
}
