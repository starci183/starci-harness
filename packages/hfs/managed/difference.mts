// difference.mts - what a managed file must say, in a form an agent applies by hand: the unified diff that turns the file found into its template, or the
// whole expected text when there is none. Nothing here writes: `starci app check` prints it and the agent edits.

/** Unchanged lines shown around a change. */
const CONTEXT = 2;

type Mark = ' ' | '-' | '+';
interface Line { mark: Mark; text: string }

/** The shortest edit from `found` to `expected` as marked lines: `-` stands in the file and goes, `+` is missing from it. */
function edit(found: readonly string[], expected: readonly string[]): Line[] {
  let head = 0;
  while (head < found.length && head < expected.length && found[head] === expected[head]) head += 1;
  let tail = 0;
  while (tail < found.length - head && tail < expected.length - head && found[found.length - 1 - tail] === expected[expected.length - 1 - tail]) tail += 1;
  const from = found.slice(head, found.length - tail);
  const to = expected.slice(head, expected.length - tail);
  // Longest common subsequence of the middle; the equal head and tail keep it small.
  const width = to.length + 1;
  const common = new Uint32Array((from.length + 1) * width);
  const at = (row: number, column: number): number => common[row * width + column] as number;
  for (let row = from.length - 1; row >= 0; row -= 1) {
    for (let column = to.length - 1; column >= 0; column -= 1) {
      common[row * width + column] = from[row] === to[column] ? at(row + 1, column + 1) + 1 : Math.max(at(row + 1, column), at(row, column + 1));
    }
  }
  const middle: Line[] = [];
  let row = 0, column = 0;
  while (row < from.length || column < to.length) {
    if (row < from.length && column < to.length && from[row] === to[column]) { middle.push({ mark: ' ', text: from[row] as string }); row += 1; column += 1; }
    else if (row < from.length && (column === to.length || at(row + 1, column) >= at(row, column + 1))) { middle.push({ mark: '-', text: from[row] as string }); row += 1; }
    else { middle.push({ mark: '+', text: to[column] as string }); column += 1; }
  }
  const same = (lines: readonly string[]): Line[] => lines.map((text) => ({ mark: ' ', text }));
  return [...same(found.slice(0, head)), ...middle, ...same(found.slice(found.length - tail))];
}

const linesOf = (text: string): string[] => (text === '' ? [] : text.replace(/\n$/, '').split('\n'));

/**
 * The unified diff that turns `found` into `expected`: `-` is in the file, `+` is what the template says. `startLine` is the line of the file `found` begins
 * at, when only a part of the file is managed. Texts that differ only in the newline at the end say so.
 */
export function differenceOf(file: string, found: string, expected: string, startLine = 1): string {
  const lines = edit(linesOf(found), linesOf(expected));
  const changed = lines.flatMap((line, index) => (line.mark === ' ' ? [] : [index]));
  if (changed.length === 0) return `${file}: ${expected.endsWith('\n') ? 'ends without a newline; the template ends with one' : 'ends with a newline; the template does not'}`;
  const hunks: { start: number; end: number }[] = [];
  for (const index of changed) {
    const last = hunks.at(-1);
    if (last && index - CONTEXT <= last.end + CONTEXT + 1) last.end = index;
    else hunks.push({ start: index, end: index });
  }
  const out = [`--- a/${file}`, `+++ b/${file}`];
  for (const { start, end } of hunks) {
    const first = Math.max(0, start - CONTEXT);
    const shown = lines.slice(first, end + CONTEXT + 1);
    const before = lines.slice(0, first);
    const count = (list: readonly Line[], skip: Mark): number => list.filter((line) => line.mark !== skip).length;
    const range = (skip: Mark): string => { const length = count(shown, skip); return `${String(startLine + count(before, skip) - (length === 0 ? 1 : 0))},${String(length)}`; };
    out.push(`@@ -${range('+')} +${range('-')} @@`, ...shown.map((line) => `${line.mark}${line.text}`));
  }
  return out.join('\n');
}
