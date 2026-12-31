// Linear-time text trimming and `<placeholder>` replacement for the HFS path and prose checks.

/** `text` without its trailing characters that are in `chars`. */
export function trimTrailingChars(text: string, chars: string): string {
  let last = text.length - 1;
  while (last >= 0 && chars.includes(text[last] as string)) last -= 1;
  return text.slice(0, last + 1);
}
