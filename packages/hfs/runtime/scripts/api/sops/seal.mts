// seal.mts - one `sops encrypt` of a plaintext document held in memory: `starci app secret set` (including --generate)
// (scripts/hfs/secret/secret.mts). The plaintext travels on the child's stdin and never on its argument list, so it is not visible in a
// process listing; the ciphertext comes back on stdout.
import { spawnSync } from 'node:child_process';
import { sopsIdentityEnv } from '../../../engine/secrets.mjs';
import { resolveSops, runSelectedSops, type SopsInvocation, type SopsResult } from './lib.mjs';

/**
 * Run `<bin> encrypt` (bin null: the sops resolveSops finds) over `plaintext` of format `inputType` (json, yaml or dotenv). Sops reads stdin only with a `--filename-override`, the path the sealed
 * file will have: recipients are age keys (`--age`), and when none are given sops picks them from the repository's .sops.yaml for that path. `config` names
 * the sops configuration to read instead of the repository's (a rule-less member sealed to its own recipients). {status, stdout, stderr, error}.
 */
export function seal(bin: string | null, { inputType, plaintext, recipients = [], filenameOverride, config = null }: { inputType: string; plaintext: string | Buffer; recipients?: string[]; filenameOverride: string; config?: string | null }, { invocation = null, env = process.env, cwd = undefined, maxBuffer = 16 * 1024 * 1024, timeout = undefined }: { invocation?: SopsInvocation | null; env?: NodeJS.ProcessEnv; cwd?: string | undefined; maxBuffer?: number; timeout?: number | undefined } = {}): SopsResult {
  const args = [...(config ? ['--config', config] : []), 'encrypt', '--input-type', inputType, '--output-type', inputType, '--filename-override', filenameOverride];
  if (recipients.length) args.push('--age', recipients.join(','));
  const selected = sopsIdentityEnv(env);
  if (selected.error?.identityRefusal === 'inline-context-unqualified') return runSelectedSops(bin, { operation: 'seal', params: { inputType, plaintext, recipients, filenameOverride } }, { selection: selected, invocation, env, cwd, maxBuffer, timeout });
  if (selected.error) return { status: null, stdout: '', stderr: '', error: selected.error };
  const selectedEnv = selected.env as NodeJS.ProcessEnv; // every SopsIdentity without an error carries its env
  const exe = bin ?? resolveSops(selectedEnv);
  if (!exe) return { status: null, stdout: '', stderr: '', error: Object.assign(new Error('sops is not installed (Windows: winget install Mozilla.SOPS)'), { code: 'SOPS_MISSING' }) };
  const r = spawnSync(exe, args, { cwd, env: selectedEnv, input: plaintext, encoding: 'utf8', windowsHide: true, maxBuffer });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr, error: r.error ?? null };
}
