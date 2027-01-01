// shared-strings.mts - strings the threads of a process make once between them: the first that asks for one makes it, and whoever asks later reads what it made.
// Their bytes lie in memory the threads share; each caller gets a string of its own, so no thread holds on to another's.
/// <reference lib="es2024.sharedmemory" />
import { isAscii } from 'node:buffer';

/** What the threads are handed. */
export interface SharedStringsMemory {
  /** Per string: its state, and where its bytes lie. */
  readonly table: Int32Array<SharedArrayBuffer>;
  readonly bytes: SharedArrayBuffer;
  /** How much of `bytes` is taken. */
  readonly taken: Int32Array<SharedArrayBuffer>;
}

/** UNMADE, MAKING, then one of: NARROW in one-byte characters, WIDE for any other string, NONE for the answer that there is none, and UNSHARED for one every thread makes itself. */
const UNMADE = 0, MAKING = 1, NARROW = 2, WIDE = 3, NONE = 4, UNSHARED = 5;
const STATE = 0, OFFSET = 1, LENGTH = 2, FIELDS = 3;

const MOST_BYTES = 1024 * 1024 * 1024;
const GROWTH = 8 * 1024 * 1024;
/** How long a caller waits for the thread that is making the string it wants before it makes one itself. */
const PATIENCE = 200;

export const shareStrings = (count: number): SharedStringsMemory => ({
  table: new Int32Array(new SharedArrayBuffer(Math.max(1, count) * FIELDS * Int32Array.BYTES_PER_ELEMENT)),
  bytes: new SharedArrayBuffer(GROWTH, { maxByteLength: MOST_BYTES }),
  taken: new Int32Array(new SharedArrayBuffer(Int32Array.BYTES_PER_ELEMENT)),
});

/** What the maker of a string hands over: its text or its UTF-8 bytes, null for none, undefined for one that is not to be shared. */
export type Made = string | Buffer | null | undefined;

/** The shared strings as one thread sees them. */
export class SharedStrings {
  private readonly memory: SharedStringsMemory;

  constructor(memory: SharedStringsMemory) { this.memory = memory; }

  /** The string, made now when nobody has; null for none, undefined when the caller has to make its own. */
  at(index: number, make: () => Made): string | null | undefined {
    this.make(index, make);
    return this.text(index);
  }

  /** Makes the string when nobody has, and waits a moment for who is at it. */
  make(index: number, make: () => Made): void {
    const { table } = this.memory, from = index * FIELDS;
    if (Atomics.load(table, from + STATE) >= NARROW) return;
    if (Atomics.compareExchange(table, from + STATE, UNMADE, MAKING) === UNMADE) this.settle(index, make);
    else Atomics.wait(table, from + STATE, MAKING, PATIENCE);
  }

  /** The string as it was made; null for none, undefined when it is not made or not shared. */
  text(index: number): string | null | undefined {
    const { table, bytes } = this.memory, from = index * FIELDS, state = Atomics.load(table, from + STATE);
    if (state === NONE) return null;
    if (state !== NARROW && state !== WIDE) return undefined;
    return Buffer.from(bytes, table[from + OFFSET] as number, table[from + LENGTH] as number).toString(state === NARROW ? 'latin1' : 'utf8');
  }

  private settle(index: number, make: () => Made): void {
    const { table } = this.memory, from = index * FIELDS;
    let state = UNSHARED;
    // A maker that throws leaves the string to every caller, which then meets the error itself.
    try { state = this.keep(from, make()); } finally {
      Atomics.store(table, from + STATE, state);
      Atomics.notify(table, from + STATE);
    }
  }

  private keep(from: number, made: Made): number {
    if (made === null) return NONE;
    if (made === undefined) return UNSHARED;
    const held = typeof made === 'string' ? Buffer.from(made, 'utf8') : made;
    const offset = this.take(held.length);
    if (offset === null) return UNSHARED;
    held.copy(Buffer.from(this.memory.bytes, offset, held.length));
    this.memory.table[from + OFFSET] = offset;
    this.memory.table[from + LENGTH] = held.length;
    return isAscii(held) ? NARROW : WIDE;
  }

  /** Room for so many bytes; null once the threads hold all they may. */
  private take(length: number): number | null {
    const { bytes, taken } = this.memory;
    const offset = Atomics.add(taken, 0, length), end = offset + length;
    if (end > MOST_BYTES) { Atomics.sub(taken, 0, length); return null; }
    // Growing fails when another thread has grown it further in the meantime, which is as good, and when the computer has no memory left.
    if (bytes.byteLength < end) try { bytes.grow(Math.min(MOST_BYTES, end + GROWTH)); } catch { /* the length tells the two apart */ }
    return bytes.byteLength < end ? null : offset;
  }
}
