// secrets.mts - HFS_PLAINTEXT_SECRET (`plaintext-secret`): secrets exist only as `.starcistacks/<env>/<stack>/secrets/<slug>.enc` sops envelopes.
// It judges the tracked tree with the one list of secret shapes the push scan refuses (scripts/lib/secret-patterns.mts):
//   - a tracked file that is a secret by being (an env file, a key file, a credentials file, a plaintext member of a
//     secrets directory), and every path a forbidden `external` slot names HFS_PLAINTEXT_SECRET for (the slot manifest);
//   - a tracked `.enc` that is not a sops envelope (an encrypted-looking file that holds plaintext);
//   - a line of any other tracked text file that matches a secret pattern.
// A finding names the file, the line and the pattern, never the value.
import fs from 'node:fs';
import path from 'node:path';
import { FORBIDDEN_FILES, secretHitsInFile } from '../../lib/secret-patterns.mjs';
import { SECRETS_CACHE_FILE, secretRecordFaults } from '../../lib/secret-records.mjs';
import { isSopsEnvelope } from '../../lib/sops-envelope.mjs';
import { found, readText } from './read.mjs';
import type { Parsed, Repo, Resolver } from './rule-types.mjs';

const PLAINTEXT_SECRET = 'HFS_PLAINTEXT_SECRET';
/** Files whose lines are not secrets: a lockfile carries integrity hashes, never a credential. */
export const secretReadsContent = (file: string): boolean => !/(^|\/)package-lock\.json$/u.test(file);

/** True when the slot `id` of the manifest reports HFS_PLAINTEXT_SECRET for the paths it forbids. */
export const slotOwnsSecrets = (slot: Parsed) => slot?.rules?.includes(PLAINTEXT_SECRET) === true;

/** A legacy root secrets.env is reported even when ignored; its presence is enough, so no value is read. */
export function untrackedSecretFindings({ repoRoot, files, repo }: { repoRoot: string; files: string[]; repo: Repo }) {
  if (repo.profile !== 'app' || files.includes('secrets.env')) return [];
  try {
    if (!fs.statSync(path.join(repoRoot, 'secrets.env')).isFile()) return [];
  } catch {
    return [];
  }
  return [found(PLAINTEXT_SECRET, 'secrets.env', 'secrets.env is an untracked plaintext secret at the app root; seal it with starci app secret set --env <env> into .starcistacks/<env>/<stack>/secrets/<slug>.enc and remove the plaintext file; read materialized values by *_FILE', { level: 'warning', pattern: 'untracked-secrets-env' })];
}

/** The findings of a file of the committed secrets cache: it is judged by what it holds (codes, paths, positions and digests, secret-records.mts), never by the `secrets/` folder it sits in. */
function cacheRecordFindings(file: string, text: string) {
  const faults = secretRecordFaults(text);
  if (faults.length === 0) return [];
  const more = faults.length > 1 ? ` (and ${faults.length - 1} more)` : '';
  return [found(PLAINTEXT_SECRET, file, `${file}: ${faults[0]}${more}; the secrets cache holds codes, paths, positions and digests only, so a file that holds more may carry secret material; regenerate it with starci app check --gate secrets`, { pattern: 'secrets-cache-record' })];
}

/**
 * The findings of `plaintext-secret` for one tracked file that no forbidden slot claims: a secret by being (an env file, a key file), an `.enc` that is
 * no sops envelope, or a line that matches a secret pattern. `text` is the file's text, or null when it cannot be read (binary, too
 * large, absent). The whole-tree check reads the work tree and the commit hook (`starci app check --staged`) reads the staged blob: one judgement.
 */
export function secretFileFindings({ file, text, manifestText }: { file: string; text: string | null; manifestText?: string | null | undefined }) {
  const being = FORBIDDEN_FILES.find((rule: Parsed) => rule.test(file));
  if (being) return [found(PLAINTEXT_SECRET, file, `${file} is a plaintext secret by being (${being.name}); a secret is committed only as a sops envelope at .starcistacks/<env>/<stack>/secrets/<slug>.enc`, { pattern: being.name })];
  if (text === null || text === undefined || !secretReadsContent(file)) return [];
  if (SECRETS_CACHE_FILE.test(file)) return cacheRecordFindings(file, text);
  if (/\.enc(?:\.yaml)?$/.test(file)) return isSopsEnvelope(text) ? [] : [found(PLAINTEXT_SECRET, file, `${file} is named like a sealed secret but is not a sops envelope; encrypt the value with sops and commit only the envelope`, { pattern: 'sops-not-envelope' })];
  const findings = [];
  const seen = new Set();
  for (const { line, pattern } of secretHitsInFile(file, text, typeof manifestText === 'string' ? { manifestText } : {})) {
    if (seen.has(pattern)) continue;
    seen.add(pattern);
    findings.push(found(PLAINTEXT_SECRET, file, `${file}:${line} holds a plaintext secret (${pattern}); seal it with sops at .starcistacks/<env>/<stack>/secrets/<slug>.enc and read it by *_FILE`, { line, pattern }));
  }
  return findings;
}

/** The application-stacks manifest beside a README (the one other file a README's secret findings read), in the README's own scope; null for any other file. */
export const readmeManifestOf = (file: string): string[] | null => (/(?:^|\/)README\.md$/.test(file) ? [path.posix.join(path.posix.dirname(file), '.starcistacks/application-stacks.yaml')] : null);

/** The findings of `plaintext-secret` over `files` (tracked paths) of `repoRoot`; `resolver` names the slots. */
export function secretFindings({ repoRoot, files, resolver }: { repoRoot: string; files: string[]; resolver: Resolver }) {
  const findings = [];
  for (const file of files) {
    const slot = resolver.classifyPath(file);
    if (slot.status === 'forbidden' && slotOwnsSecrets(resolver.slot(slot.slot))) {
      const destination = slot.goesTo ? `; it belongs at ${slot.goesTo}` : '';
      findings.push(found(PLAINTEXT_SECRET, file, `${file} is a plaintext secret file tracked in ${slot.slot}${destination}`, { slot: slot.slot, goesTo: slot.goesTo }));
      continue;
    }
    const manifestPath = readmeManifestOf(file)?.[0];
    const manifestText = manifestPath === undefined ? undefined : readText(repoRoot, manifestPath);
    findings.push(...secretFileFindings({ file, text: secretReadsContent(file) ? readText(repoRoot, file) : null, manifestText }));
  }
  return findings;
}

// The age identity stays on the host: `.claude/secret.env` (SOPS_AGE_KEY) or the sops config dir's `keys.txt`,
// both host-local files. A tracked `secret.env`, `keys.txt` or `*.agekey` is the identity committed.
const AGE_KEY_FILE = /^\.claude\/secret\.env$|(?:^|\/)keys\.txt$|\.agekey$/i;
export function ageKeyCustodyFindings({ files, inScope }: { files: string[]; inScope: (file: string) => boolean }) {
  const findings = [];
  for (const file of files.filter((f: Parsed) => !inScope || inScope(f))) {
    if (!AGE_KEY_FILE.test(file)) continue;
    findings.push(found('HFS_AGE_KEY_CUSTODY', file,
      `${file} is a tracked sops/age identity file; the age key lives only in the host-local .claude/secret.env or the sops keys.txt - never commit the identity`));
  }
  return findings;
}
