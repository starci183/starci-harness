// shape-pick.mts - what a gallery record says it picked (`pick` of a part, contexts/project/gallery.md PROJECT-GALLERY-11), held beside what its code draws (shape-drawn.mts). It
// suggests and never refuses (owner, 2026-12-23): a reminder is told only when the facts it needs were counted, and it falls silent once the part says `why` or a finding of the last
// round names the row.
import type { PickAnswer, PickBook } from '../runtime/scripts/hfs/shape-yaml.mjs';
import type { DrawnUse } from './shape-drawn.mjs';

export interface PickNote {
  /** The part it is about, or null when the code does not tell which one it draws. */
  part: string | null;
  /** The row that is suggested or that the part names. */
  ref: string;
  /** `differs`: the drawn component is not the row's. `row`: they agree and the part may write this `pick`. */
  kind: 'differs' | 'row';
  says: string;
}

const tokens = (name: string): string[] => name.replace(/([a-z0-9])([A-Z])/gu, '$1 $2').toLowerCase().split(/[^a-z0-9]+/u).filter((one) => one !== '');
const text = (value: unknown): value is string => typeof value === 'string' && value.trim() !== '';
const plain = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** The part a drawn component is, by the names the code gives it; null when none or two fit. */
function partOf(use: DrawnUse, parts: readonly string[]): string | null {
  const named = use.names.map((name) => tokens(name));
  const fits = parts.filter((id) => named.some((words) => tokens(id).every((word) => words.includes(word))));
  const longest = Math.max(0, ...fits.map((id) => tokens(id).length));
  const best = fits.filter((id) => tokens(id).length === longest);
  return best.length === 1 ? best[0] as string : null;
}

/** The counted facts in words; what could not be counted is said to be unknown. */
export function factsSay({ facts }: DrawnUse): string {
  const said = [`${facts['options'] === undefined ? 'options unknown' : `${String(facts['options'])} options`}`];
  if (facts['options'] !== undefined) said.push(facts['label'] === undefined ? 'longest label unknown' : `longest label ${String(facts['label'])} characters`);
  if (facts['rows'] !== undefined) said.push(`${String(facts['rows'])} rows`);
  if (facts['toolbar'] === true) said.push('in a toolbar');
  return said.join(', ');
}

/** What the picks of a record and its drawn components have to say to each other. */
export function pickNotes({ doc, uses, book, family }: { doc: Record<string, unknown>; uses: readonly DrawnUse[]; book: PickBook; family: string }): PickNote[] {
  const parts = plain(doc['parts']) ? doc['parts'] : {};
  const partsOf = (id: string | null): Record<string, unknown> => { const part = id === null ? undefined : parts[id]; return plain(part) ? part : {}; };
  const picked = (id: string): PickAnswer | undefined => { const ref = partsOf(id)['pick']; return text(ref) ? book.answer(ref, family) : undefined; };
  const rounds = plain(doc['review']) && Array.isArray(doc['review']['rounds']) ? doc['review']['rounds'] as { findings?: unknown }[] : [];
  const findings = [...rounds].reverse().find((round) => Array.isArray(round.findings))?.findings as { law?: unknown }[] | undefined;
  const isAnswered = (ref: string): boolean => (findings ?? []).some((finding) => text(finding.law) && finding.law.split(/[\s,;`()]+/u).includes(ref));
  /** A part of a page always says why it stands there, so there `why` answers only when it names the component. */
  const isKept = (id: string | null, component: string): boolean => { const why = partsOf(id)['why']; return text(partsOf(id)['pick']) && text(why) && (doc['kind'] !== 'page' || why.includes(component)); };
  const notes = new Map<string, PickNote>();
  const add = (note: PickNote): void => { const key = `${String(note.part)}|${note.ref}|${note.kind}`; if (!notes.has(key)) notes.set(key, note); };
  const drawn = new Set(uses.map((use) => use.component));
  const taken = new Set<string>();
  for (const use of uses) {
    const own = partOf(use, Object.keys(parts));
    // options with a sentence, a picture or a colour, and the ones in a toolbar, are chosen by another row than their count; what could not be read is not judged
    const isCounted = use.facts['options'] === undefined || (use.facts['named'] === true && use.facts['toolbar'] !== true);
    const led = isCounted ? book.suggest(use.component, use.facts, family) : undefined;
    const agreed = isCounted && led === undefined ? [...new Set(book.using(use.component, family).map((one) => one.choice))].map((choice) => book.decide(choice, use.facts, family)).filter((one) => one?.use === use.component) : [];
    const row = led ?? (agreed.length === 1 ? agreed[0] : undefined);
    // a part that picked in the same choice is the one drawn here, when its id does not say so itself
    const sameChoice = row === undefined ? [] : Object.keys(parts).filter((id) => picked(id)?.choice === row.choice);
    const part = own ?? (sameChoice.length === 1 ? sameChoice[0] as string : null);
    if (part !== null) taken.add(part);
    if (row === undefined) continue;
    const counted = use.counted === undefined ? '' : `; counted at ${use.counted}`;
    const where = `${factsSay(use)}, draws ${use.component} (${use.at}${counted})`;
    if (led === undefined) {
      if (part !== null && partsOf(part)['pick'] === undefined) add({ part, ref: row.ref, kind: 'row', says: `${where}: \`pick: ${row.ref}\`` });
      continue;
    }
    if (isKept(part, use.component) || isAnswered(led.ref)) continue;
    add({ part, ref: led.ref, kind: 'differs', says: `${where}; suggested ${led.use} (${led.ref}): ${led.when}; keeping it takes ${part === null ? 'a `pick` and a `why` on its part' : 'a `why`'}` });
  }
  for (const id of Object.keys(parts)) {
    const answer = picked(id);
    if (answer === undefined || answer.use === 'none' || drawn.has(answer.use) || taken.has(id) || isAnswered(answer.ref)) continue;
    // told only when another component of the same choice stands there: the answer may be drawn deeper, by a component of the app
    const rivals = [...new Set([...Object.keys(answer.not), ...book.rows(answer.choice, family).map((one) => one.use)])].filter((name) => drawn.has(name));
    const [rival] = rivals;
    if (rival === undefined || rivals.length > 1 || isKept(id, rival)) continue;
    add({ part: id, ref: answer.ref, kind: 'differs', says: `picks ${answer.use} (${answer.ref}), and the code draws ${rival} (${uses.find((use) => use.component === rival)?.at ?? ''}); keeping it takes a \`why\`` });
  }
  return [...notes.values()];
}

/** One note as a line: the part first, and how sure the tool is of it. */
export const noteLine = ({ part, says }: PickNote): string => `${part ?? 'a part the code does not name (look whether it stands on these pictures)'}: ${says}`;
