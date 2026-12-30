// shape-form.mts - the form of a shape record and of its data, judged by modules/schemas/gallery-shape.schema.yaml and gallery-shape-data.schema.yaml, the way the stack
// inventory is judged by its schema file. What the walker says is
// turned into plain words here, and a problem is given the line of the record it stands on.
import fs from 'node:fs';
import { parseYaml } from '../../engine/yaml.mjs';
import { validateAgainstSchema } from '../lib/json-schema.mjs';

const schemaOf = (name: string): unknown => parseYaml(fs.readFileSync(new URL(`../../modules/schemas/${name}.schema.yaml`, import.meta.url), 'utf8'));
const RECORD = schemaOf('gallery-shape');
const DATA = schemaOf('gallery-shape-data');

/** What a missing key is for, said beside its name. */
const MISSING: Readonly<Record<string, string>> = Object.freeze({
  purpose: 'needs purpose: one sentence on what it is for and who comes to it, written before the code (contexts/media/shape/record.yaml)',
  area: 'needs area, the part of the product it belongs to, in kebab case',
  review: 'needs review: null until somebody has looked (contexts/media/shape/review-record.yaml)',
});

/** A pattern of the schema, in words. */
const patternWords = (pattern: string): string => {
  if (pattern === '\\S') return 'is empty';
  if (pattern.startsWith('^/')) return 'is not an address starting with "/"';
  if (pattern.includes('(?:/')) return 'is not a shape, `<shape>` or `<view>/<shape>` in kebab case';
  return pattern.startsWith('^[a-z0-9]') ? 'is not kebab case' : 'does not have its form';
};

const TYPES: Readonly<Record<string, string>> = Object.freeze({
  string: 'is not a text', object: 'is not a map', array: 'is not a list', boolean: 'is not true or false', integer: 'is not a whole number',
  'object|null': 'is neither null nor a map', 'array|null': 'is neither null nor a list', 'string|array': 'is neither a text nor a list of texts',
});

/** One message of the walker in plain words; null for what the rules in code say better. */
function inWords(message: string): string | null {
  const split = /^\$\.?(.*?): (.*)$/su.exec(message);
  if (split === null) return message;
  const [, at = '', says = ''] = split;
  // a pick and the one component of a part are judged in code, which names the choice they are made by
  if (/^(?:views\.[^.]+\.)?parts\.[^.]+\.(?:pick(?:\[\d+\])?|component)$/u.test(at) && !says.startsWith('empty')) return null;
  const said = (text: string): string => (at === '' ? text : `${at} ${text}`);
  const missing = /^missing (.+)$/u.exec(says)?.[1];
  if (missing !== undefined) return said(MISSING[missing] ?? `needs ${missing}`);
  if (says.startsWith('key does not match ')) return `${at} is neither the name of an operation nor /<path> or <METHOD> /<path>`;
  if (says === 'unknown key') return `${at.includes('.') ? at.slice(0, at.lastIndexOf('.')) : ''} has an unknown key \`${at.slice(at.lastIndexOf('.') + 1)}\``.trim();
  const type = /^expected (.+)$/u.exec(says)?.[1];
  if (type !== undefined) return said(TYPES[type] ?? `is not ${type}`);
  const pattern = /(?:^key|^".*") does not match (.+)$/su.exec(says)?.[1];
  if (pattern !== undefined) return said(patternWords(pattern));
  const outside = /^(.+) is outside \[(.+)\]$/su.exec(says);
  if (outside !== null) return said(`is ${outside[1] ?? ''}: write one of ${outside[2] ?? ''}`);
  if (says === 'empty or too short' || says.startsWith('needs at least')) return said('is empty');
  const most = /^holds more than (\d+)/u.exec(says)?.[1];
  return said(most === undefined ? says : `holds more than ${most}`);
}

const plainWords = (messages: readonly string[]): string[] => [...new Set(messages.map(inWords).filter((problem): problem is string => problem !== null))];

/** The problems of the form of a record, in plain words, each opening with the path it stands on. */
export function formProblems(doc: unknown): string[] {
  return plainWords(validateAgainstSchema(doc, RECORD).filter((message) => !message.endsWith(' matches no alternative')));
}

/** An action that does nothing: none of the four ways is named. */
const IDLE = /^(.*\.actions\[\d+\]): anyOf matches no alternative$/u;

/** The problems of the form of the data, each opening with its shape and key. */
export function dataFormProblems(data: unknown): string[] {
  const messages = validateAgainstSchema(data, DATA);
  const idle = new Set(messages.map((message) => IDLE.exec(message)?.[1]).filter((at) => at !== undefined));
  const said = messages.flatMap((message) => {
    const at = IDLE.exec(message)?.[1];
    if (at !== undefined) return [`${at}: does nothing: name click, eval or press, or type with into`];
    if (message.endsWith(' matches no alternative')) return [];
    const [where = '', says = ''] = message.split(': ');
    return idle.has(where) && says.startsWith('missing ') ? [] : [message];
  });
  return plainWords(said);
}

const escaped = (text: string): string => text.replaceAll(/[.*+?^${}()|[\]\\]/gu, '\\$&');
const indentOf = (line: string): number => line.length - line.trimStart().length;
const isBlank = (line: string): boolean => line.trim() === '' || line.trimStart().startsWith('#');

/**
 * The line a path such as `views.add.parts.tool.pick` or `review.findings[1].why` stands on, counted from 1; the line of the last part of it that is found (a map written on one
 * line holds the rest), or null when not even its first key is.
 */
export function lineOf(source: string, at: string): number | null {
  const lines = source.split(/\r?\n/u);
  let [from, depth, found]: [number, number, number | null] = [0, -1, null];
  for (const step of at.match(/[^.[\]]+|\[\d+\]/gu) ?? []) {
    const item = /^\[(\d+)\]$/u.exec(step)?.[1];
    const key = item === undefined ? new RegExp(`^\\s*(?:- )?(["']?)${escaped(step)}\\1\\s*:`, 'u') : null;
    let [next, level, count]: [number | null, number | null, number] = [null, null, -1];
    for (let index = from; index < lines.length; index += 1) {
      const line = lines[index] as string;
      if (isBlank(line)) continue;
      const indent = indentOf(line);
      // a list may stand at the indent of its key
      if (indent < depth || (indent === depth && !(item !== undefined && line.trimStart().startsWith('- ')))) break;
      level ??= indent;
      if (key !== null ? indent === level && key.test(line) : indent === level && line.trimStart().startsWith('-') && (count += 1) === Number(item)) { next = index; break; }
    }
    if (next === null) break;
    found = next + 1;
    depth = indentOf(lines[next] as string);
    from = next + 1;
  }
  return found;
}

/** A problem with the line of the record before it, when the path it opens with is found there. */
export function withLine(source: string, problem: string): string {
  const at = /^(?:title|area|purpose|kind|at|component|select|with|questions|workspace|form|parts|shapes|considered|views|review)(?:[.[][^ ]*)?/u.exec(problem)?.[0];
  const line = at === undefined ? null : lineOf(source, at.replace(/[:,;]$/u, ''));
  return line === null ? problem : `line ${String(line)}: ${problem}`;
}
