// secret-custody.mts - where a sealed file may lie: an app has one encrypted custody path, .starcistacks/<env>/<stack>/secrets/ at the app
// root (HFS_SECRET_CUSTODY). What a file holds is `plaintext-secret`'s (secrets.mts).
import { secretFindings } from './secrets.mjs';
import { found } from '../read.mjs';
import type { Finding, Parsed, Repo } from '../rule-types.mjs';
import { UNIT_PATH_SOURCE } from '../../../lib/stack-units.mjs';

const SECRET_CUSTODY = 'HFS_SECRET_CUSTODY';

const SEALED_HOME = new RegExp(String.raw`^${UNIT_PATH_SOURCE}secrets/[^/]+\.enc(?:\.yaml)?$`, 'iu');

function custodyPathFinding(file: string, repo: Repo, findings: Finding[]) {
  if (!/\.enc(?:\.yaml)?$/iu.test(file)) return;
  if (repo.profile !== 'app') findings.push(found(SECRET_CUSTODY, file, `${file} is a sealed file inside a side tree; an app keeps *.enc only at the app root under .starcistacks/<env>/<stack>/secrets/.`, { pattern: 'sealed-file-home' }));
  else if (!SEALED_HOME.test(file)) findings.push(found(SECRET_CUSTODY, file, `${file} is a sealed file outside .starcistacks/<env>/<stack>/secrets/; an app has exactly one encrypted custody path.`, { pattern: 'sealed-file-home' }));
}

/** Raw custody findings. */
export function sealedSecretCustodyFindings({ files, repo }: { files: string[]; repo: Repo }) {
  const findings: Finding[] = [];
  for (const file of files) custodyPathFinding(file, repo, findings);
  return findings;
}

/** The plaintext secrets and the sealed files out of their home, as one list. */
export function sealedSecretFindings(input: Parsed) {
  return [...secretFindings(input), ...sealedSecretCustodyFindings(input)];
}
