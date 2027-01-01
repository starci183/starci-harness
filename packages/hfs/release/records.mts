// records.mts - the release records of an app, all under <git common dir>/starci-release (gate.mts releaseDir):
//   <head>.l4.json        the L4 record: every gate of the release gate passed on a clean HEAD (gate.mts writes it)
//   <head>.urgent.json    the URGENT record: `app release push --urgent` tagged and pushed HEAD after the
//                         fast local checks alone; it names who (role), why (reason), the checks with their verdicts and the commit, and
//                         carries the back-fill verdict once `app check --release --backfill <tag>` has run the full gate on the same commit
import fs from 'node:fs';
import path from 'node:path';

export const URGENT_SCHEMA = 'starci-app-urgent-record/1';
/** The rule an urgent record states: CI and the full gate wait for the back-fill, the safety floor of the deploy never does. */
export const URGENT_RULING = 'an urgent release ships after the fast local checks; the full gate runs later on the same tag (app check --release --backfill) and the deploy safety floor is never skipped';

// reason: release records are JSON parsed from disk; each reader checks the fields it uses
type Json = any;

const readJson = (file: string): Json => {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
};

const writeJson = (file: string, value: unknown): void => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
};

export const l4Path = (dir: string, head: string): string => path.join(dir, `${head}.l4.json`);
export const urgentPath = (dir: string, head: string): string => path.join(dir, `${head}.urgent.json`);

/** The urgent record of `head`, or null when there is none or it is not an urgent record of that head. */
export function readUrgent(dir: string, head: string): Json {
  const record = readJson(urgentPath(dir, head));
  return record?.schema === URGENT_SCHEMA && record.head === head ? record : null;
}

export const writeUrgent = (dir: string, record: Json): void => writeJson(urgentPath(dir, record.head), record);

/** The trailer keys an urgent release writes into its tag annotation (WP3 of contexts/work/release.md): the tag's CI run reads them to back-fill the record. */
export const URGENT_TRAILER = 'Starci-Urgent';
export const URGENT_REASON_TRAILER = 'Starci-Urgent-Reason';

/** What the trailers of an urgent tag say: who released it and why. */
export interface UrgentTrailers { role: string; reason: string }

/** The role as a trailer value: the caller's role name (letters, digits, dot, dash, underscore); anything else becomes a dash. */
const trailerRole = (role: string): string => role.replaceAll(/[^\w.-]/gu, '-');

/** The trailer block of an urgent tag annotation: one `Starci-Urgent: <role>` and one `Starci-Urgent-Reason: <text>` line (the reason is one line, so it cannot forge a trailer). */
export function urgentTrailerBlock(role: string, reason: string): string {
  return `${URGENT_TRAILER}: ${trailerRole(role)}\n${URGENT_REASON_TRAILER}: ${reason.replaceAll(/\s+/gu, ' ').trim()}`;
}

/**
 * The urgent trailers of a tag annotation, read from its last paragraph (the place `git interpret-trailers` reads), or null when it has none.
 * Both keys must be there; the last occurrence of a key wins, like git's own parse.
 */
export function parseUrgentTrailers(message: string): UrgentTrailers | null {
  const last = message.replaceAll('\r\n', '\n').trim().split(/\n\s*\n/u).at(-1) ?? '';
  const found = new Map<string, string>();
  for (const line of last.split('\n')) {
    const match = /^([A-Za-z][A-Za-z0-9-]*):[ \t]*(.*)$/u.exec(line.trimEnd());
    if (match) found.set(match[1] as string, (match[2] as string).trim());
  }
  const role = found.get(URGENT_TRAILER);
  const reason = found.get(URGENT_REASON_TRAILER);
  return role && reason ? { role, reason } : null;
}
