// secrets.mts - HFS_PLAINTEXT_SECRET (`plaintext-secret`): secrets exist only as `.starcistacks/<env>/<stack>/secrets/<provider>.enc.yaml` sops envelopes.
// It judges the tracked tree with the one list of secret shapes the push scan refuses (scripts/lib/secret-patterns.mts):
//   - a tracked file that is a secret by being (an env file, a key file, a credentials file, a plaintext member of a
//     secrets directory), and every path a forbidden `external` slot names HFS_PLAINTEXT_SECRET for (the slot manifest);
//   - a tracked `.enc` that is not a sops envelope (an encrypted-looking file that holds plaintext);
//   - a line of any other tracked text file that matches a secret pattern.
// A finding names the file, the line and the pattern, never the value.
import fs from 'node:fs';
import path from 'node:path';
import { FORBIDDEN_FILES, secretHits, secretHitsInFile, secretNameLike } from '../../../lib/secret-patterns.mjs';
import { isSopsEnvelope } from '../../../lib/sops-envelope.mjs';
import { found, readText } from '../read.mjs';
import type { Parsed, Repo, Resolver } from '../rule-types.mjs';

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
  return [found(PLAINTEXT_SECRET, 'secrets.env', 'secrets.env is an untracked plaintext secret at the app root; seal it with starci app secret set --env <env> into .starcistacks/<env>/<stack>/secrets/<provider>.enc.yaml and remove the plaintext file; read materialized values by *_FILE', { level: 'warning', pattern: 'untracked-secrets-env' })];
}

// A non-dot `<name>.env` or `<name>.env.<profile>` file (deploy/prod.env, config.env.local); the example and template suffixes are shareable forms.
const ENV_FILE = /(?:^|\/)[^/.][^/]*\.env(?:\.(?!example|sample|template)[^/]*)?$/i;
const KEY_LINE = /^\s*(?:export\s+)?([A-Za-z_$][\w$]*)\s*=/;
const holdsSecretKeys = (file: string, text: string) => text.split(/\r?\n/).some((line: string) => {
  const key = KEY_LINE.exec(line);
  return Boolean(key && secretNameLike(key[1] as string)) || secretHits(file, line).length > 0;
});

/**
 * The findings of `plaintext-secret` for one tracked file that no forbidden slot claims: a secret by being (an env file, a key file), an `.enc` that is
 * no sops envelope, or a line that matches a secret pattern. `text` is the file's text, or null when it cannot be read (binary, too
 * large, absent). The whole-tree check reads the work tree and the commit hook (`starci app check --staged`) reads the staged blob: one judgement.
 */
export function secretFileFindings({ file, text, manifestText }: { file: string; text: string | null; manifestText?: string | null | undefined }) {
  const being = FORBIDDEN_FILES.find((rule: Parsed) => rule.test(file));
  if (being) return [found(PLAINTEXT_SECRET, file, `${file} is a plaintext secret by being (${being.name}); a secret is committed only as a sops envelope at .starcistacks/<env>/<stack>/secrets/<provider>.enc.yaml`, { pattern: being.name })];
  if (text === null || text === undefined || !secretReadsContent(file)) return [];
  if (ENV_FILE.test(file) && holdsSecretKeys(file, text)) return [found(PLAINTEXT_SECRET, file, `${file} is a dotenv file holding secret keys; a secret is committed only as a sops envelope at .starcistacks/<env>/<stack>/secrets/<provider>.enc.yaml`, { pattern: 'env-file' })];
  if (/\.enc(?:\.yaml)?$/.test(file)) return isSopsEnvelope(text) ? [] : [found(PLAINTEXT_SECRET, file, `${file} is named like a sealed secret but is not a sops envelope; encrypt the value with sops and commit only the envelope`, { pattern: 'sops-not-envelope' })];
  const findings = [];
  const seen = new Set();
  for (const { line, pattern } of secretHitsInFile(file, text, typeof manifestText === 'string' ? { manifestText } : {})) {
    if (seen.has(pattern)) continue;
    seen.add(pattern);
    findings.push(found(PLAINTEXT_SECRET, file, `${file}:${line} holds a plaintext secret (${pattern}); seal it with sops at .starcistacks/<env>/<stack>/secrets/<provider>.enc.yaml and read it by *_FILE`, { line, pattern }));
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
