// installed-state.mts - whether node_modules holds what the lockfile names (contexts/lane/cache/edit-reach.yaml).
//
// A lockfile says what an install should bring. A gate reads what lies in node_modules, and between a pulled raise and `npm ci` the two differ: a verdict on the old
// package, kept under the new lockfile, would stand after the install too. npm writes what it installed into `node_modules/.package-lock.json`; this module compares the two.
import { lockEntries, type LockEntry } from './fingerprint.mjs';
import fs from 'node:fs';
import path from 'node:path';

const PLACE = /(?:^|\/)node_modules\//u;
type Entry = LockEntry & { readonly optional?: boolean; readonly devOptional?: boolean; readonly link?: boolean };
const said = (entry: Entry | undefined): string => (entry === undefined ? 'absent' : [entry.version, entry.integrity, entry.link === true ? entry.resolved : undefined].map((part) => part ?? '').join(' '));

/** What npm says it installed under `root`, by place; undefined when it left no record there. */
export function installedEntries(root: string): Readonly<Record<string, LockEntry>> | undefined {
  try {
    const { packages } = JSON.parse(fs.readFileSync(path.join(root, 'node_modules', '.package-lock.json'), 'utf8')) as { packages?: Record<string, LockEntry> };
    return packages;
  } catch { return undefined; }
}

/**
 * Where the install differs from the lockfile, one line a place with what is installed there, sorted; none when it is the one the lockfile names. An optional package may be
 * absent (a build for another platform). Undefined when npm left no record: then nobody can tell.
 */
export function installDifferences(root: string, locked: Readonly<Record<string, LockEntry>> = lockEntries(root)): readonly string[] | undefined {
  const held = installedEntries(root);
  if (held === undefined) return undefined;
  return [...new Set([...Object.keys(locked), ...Object.keys(held)])].filter((place) => PLACE.test(place)).flatMap((place) => {
    const wanted = locked[place] as Entry | undefined, found = held[place] as Entry | undefined;
    if (said(wanted) === said(found) || (found === undefined && (wanted?.optional === true || wanted?.devOptional === true))) return [];
    return [`${place} ${said(found)}`];
  }).sort();
}
