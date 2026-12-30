// judge-digest.mts - the digest of the code that judges one check (contexts/lane/cache/invalidated-by.yaml): the statements of every module of the @starci packages the
// entry imports, the data files they name and the packages from elsewhere they reach (rule-digest.mts toolDigest). A record that carries it is judged again when the
// code of its judge moved, and never because a version number did. A judge that cannot be read has no digest, and a check without one is never reused.
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { combineHashes } from './hash.mjs';
import { toolDigest } from './rule-digest.mjs';
import { typescriptOf } from './app-typescript.mjs';

const known = new Map<string, string>();

/** The compiler that reads the code: the app's, else the one beside this package; null when neither is installed. */
function compiler(repoRoot: string): ReturnType<typeof typescriptOf> {
  const found = typescriptOf(repoRoot, 'be') ?? typescriptOf(repoRoot, 'fe');
  if (found !== null) return found;
  try { return createRequire(import.meta.url)('typescript') as ReturnType<typeof typescriptOf>; } catch { return null; }
}

/** Read the installed check entry itself. If it cannot be followed the caller keeps the existing whole-install fallback. */
export function fileRuleJudge(repoRoot: string, entry: URL): { code: string; fileJudges: ReadonlyMap<string, string> } | null {
  const ts = compiler(repoRoot);
  if (ts === null) return null;
  const fileJudges = new Map<string, string>();
  try {
    const code = toolDigest({ ts, entry: fileURLToPath(entry), sideRoot: path.join(repoRoot, 'be'), tools: [], fileRules: fileJudges });
    return { code, fileJudges };
  } catch {
    return null;
  }
}

/**
 * The digest of the judge made of `entries` (modules as `new URL('./x.mjs', import.meta.url)`: a file another one spawns by its path is an entry of its own, since no
 * import names it), with the app's `tools` (packages the judge loads from the app's install, by name). Null when it cannot be told.
 */
export function judgeDigest(repoRoot: string, entries: readonly URL[], tools: readonly string[] = []): string | null {
  const id = `${repoRoot}\0${entries.map((entry) => entry.href).join('\0')}\0${tools.join('\0')}`;
  const hit = known.get(id);
  if (hit !== undefined) return hit;
  const ts = compiler(repoRoot);
  if (ts === null) return null;
  try {
    const parts = Object.fromEntries(entries.map((entry, at) => [`entry${String(at)}`, toolDigest({ ts, entry: fileURLToPath(entry), sideRoot: path.join(repoRoot, 'be'), tools })]));
    const digest = combineHashes(parts);
    known.set(id, digest);
    return digest;
  } catch {
    return null;
  }
}
