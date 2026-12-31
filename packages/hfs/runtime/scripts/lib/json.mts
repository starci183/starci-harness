// json.mts — the ledger's forgiving JSON read. Every one of these rows may hold text a peer wrote or a
// truncated payload, so a malformed column is the caller's fallback, never a throw. The parse of the
// literal 'null' is kept as null (callers that want {} instead write `parseJsonOr`).
import { readParsedFile } from './read-text.mjs';

/** `text` as JSON, or `fallback` when it does not parse. */
// reason: JSON parsed from a ledger column or file is an untyped input boundary; each caller narrows what it reads.
export const parseJson = (text: string, fallback: any = null): any => {
  try { return JSON.parse(text); } catch { return fallback; }
};

/** `file` read and parsed as JSON, or `fallback` when the file is missing, unreadable or malformed. */
// reason: same parsed-JSON boundary as parseJson.
export const readJsonFile = (file: string, fallback: any = null): any => readParsedFile(file, JSON.parse, fallback);
