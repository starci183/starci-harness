// unmeasured-stacks.mts - application-stacks.yaml without the memory figures of its checks (`heavyMemoryMiB`). The check writes those figures into the file itself, and nothing it
// judges follows from them. A reader that asks the declaration for its environments or its components takes the text from here, so it cannot come to depend on a figure.
import fs from 'node:fs';

/** The block as the check writes it: its name alone, then nothing but names and whole numbers below it. Written any other way it says more than figures and stays. */
const FIGURES = /(?<![^\n])heavyMemoryMiB:[ \t]*\r?\n(?:[ \t]+(?:[\w./-]+|"[\w./-]+"|'[\w./-]+'):(?:[ \t]+\d+)?[ \t]*(?:\r?\n|(?![\s\S])))+(?![ \t])/u;

/** `text` without the block of figures. */
export const withoutFigures = (text: string): string => text.replace(FIGURES, '');

/** The text of the declaration at `file`, without the block of figures. */
export function unmeasuredStacks(file: string): string {
  return withoutFigures(fs.readFileSync(file, 'utf8'));
}
