// unpinned-manifest.mts — a package.json without its release stamps and pins. A reader that asks a manifest for its workspaces, its names or its declarations takes it from here, so
// it cannot come to depend on a version, and the check cache knows it: the read counts by what this returns (cache/read-recorder.mts), and a raise repeats nothing.
import fs from 'node:fs';

const RELEASE_FIELDS = new Set(['version', 'gitHead', 'starciSource', 'starciContent', 'starciFiles']);
const PINNED = new Set(['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies', 'overrides', 'resolutions']);
/** A version or a range; a `file:`, `workspace:` or `npm:` target says more than a version and is kept. */
const RANGE = /^[\s\d.*^~<>=|xXvV+-][^:/]*$|^[a-z]*$/u;

const blanked = (value: unknown): unknown => {
  if (typeof value === 'string') return RANGE.test(value) ? '' : value;
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? Object.fromEntries(Object.entries(value).map(([name, inner]) => [name, blanked(inner)])) : value;
};

/** The manifest without release metadata, with dependency names kept and their version ranges blanked. */
// reason: a parsed manifest is an untyped input boundary; each caller narrows what it reads.
export function unpinnedManifest(file: string): any {
  const manifest = JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, unknown> | null;
  if (manifest === null || typeof manifest !== 'object') return manifest;
  return Object.fromEntries(Object.entries(manifest).filter(([key]) => !key.startsWith('//') && !RELEASE_FIELDS.has(key)).map(([key, value]) => [key, PINNED.has(key) ? blanked(value) : value]));
}

/** `unpinnedManifest`, or `fallback` when the file is missing, unreadable or malformed. */
export const unpinnedManifestOr = (file: string, fallback: any = null): any => {
  try { return unpinnedManifest(file); } catch { return fallback; }
};
