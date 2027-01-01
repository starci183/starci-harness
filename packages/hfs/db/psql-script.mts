// psql-script.mts - many transactions as one psql script, so that a chain of migrations costs one client start however many files it has (a throwaway client container, or an exec
// into the database's own container, costs seconds on a busy computer; the SQL costs milliseconds). Each transaction has a session of its own, as if it were run by itself: psql
// connects anew before it, so a setting, a temporary table or a session lock of one never reaches the next. The script stops at the first error (ON_ERROR_STOP), and psql counts
// its lines over the whole script: `placeOf` leads a line back to the transaction and the line of its own file. A file that ends inside an open comment or quote would hide the
// end of its own transaction and the begin of the next: each commit first asks whether the transaction it ends is the one that began, and is refused when it is not.

/** One transaction: the statements around a file, and the file. */
export interface ScriptTransaction {
  /** What an error names: the migration file. */
  readonly name: string;
  readonly before: readonly string[];
  readonly file: Buffer;
  readonly after: readonly string[];
}

export interface PsqlScript {
  readonly text: Buffer;
  /** The transaction a line of the script belongs to, with the line of its file when it is one. */
  placeOf(line: number): { readonly name: string; readonly line?: number } | undefined;
  /** How many transactions were committed, from what psql printed. They end in order. */
  committed(stdout: string): number;
}

const BYTE_ORDER_MARK = Buffer.from([0xef, 0xbb, 0xbf]);
const COMMITTED = 'starci-transaction-committed';
const MARK = 'starci.transaction';
const begun = (index: number): string => `set local ${MARK} to '${String(index)}'`;
/** Refuses the commit of a transaction another file began; a file may reset every setting, the mark with them. */
const sameTransaction = (index: number): string =>
  `do $starci$ begin if coalesce(current_setting('${MARK}', true), '') not in ('', '${String(index)}') then raise exception 'the file ends inside an open comment or quote'; end if; end $starci$`;

const linesIn = (bytes: Buffer): number => bytes.reduce((sum, byte) => (byte === 0x0a ? sum + 1 : sum), 0);
/** psql passes over the mark at the head of a file, and would not in the middle of one. */
const withoutMark = (bytes: Buffer): Buffer => (bytes.subarray(0, 3).equals(BYTE_ORDER_MARK) ? bytes.subarray(3) : bytes);

/** The script of `transactions`, in order. */
export function psqlScript(transactions: readonly ScriptTransaction[]): PsqlScript {
  const parts: Buffer[] = [];
  const places: { name: string; from: number; fileFrom: number; fileTo: number }[] = [];
  let line = 1;
  const add = (part: Buffer): void => { parts.push(part); line += linesIn(part); };
  const say = (...lines: readonly string[]): void => add(Buffer.from(lines.map((one) => `${one}\n`).join('')));
  for (const [index, { name, before, file, after }] of transactions.entries()) {
    const from = line;
    say(`-- ${name}`, ...(index === 0 ? [] : ['\\connect']), '\\set ON_ERROR_STOP 1', 'begin;', ...[begun(index), ...before].map((sql) => `${sql};`));
    const fileFrom = line;
    add(withoutMark(file));
    // A last statement without its semicolon ends here, as it does at the end of a file.
    add(Buffer.from('\n;\n'));
    places.push({ name, from, fileFrom, fileTo: line });
    say(...[sameTransaction(index), ...after].map((sql) => `${sql};`), 'commit;', `\\echo ${COMMITTED}`);
  }
  return {
    text: Buffer.concat(parts),
    placeOf(at) {
      const place = places.findLast(({ from }) => from <= at);
      if (place === undefined) return undefined;
      return at >= place.fileFrom && at < place.fileTo ? { name: place.name, line: at - place.fileFrom + 1 } : { name: place.name };
    },
    committed: (stdout) => stdout.split(/\r?\n/u).filter((said) => said === COMMITTED).length,
  };
}
