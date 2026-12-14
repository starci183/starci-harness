// age-install.mts - installs `age` on a server, two ways that share one pinned release:
//   installAge         as root over passwordless sudo (stack prepare's backup encryptor, server-key's age-keygen, both run by root): the host's own
//                      package manager first (dnf, yum, apk or apt-get, detected, never assumed), then the official static binary into /usr/local/bin.
//   installAgeForUser  as the deploy user, never sudo (stack run-command, which runs age as that user only): an `age` already on PATH is used, else the
//                      official static binary goes into the user-owned USER_AGE_DIR, and the caller puts that folder at the END of PATH (USER_AGE_PATH).
// Both verify the archive's sha256 against the pin before anything is extracted.
import { firstLine } from './context.mjs';
import type { RunResult } from './context.mjs';

/** Runs a shell command on the manager (see remote.mts). */
type Run = (command: string, options?: { input?: string | undefined }) => RunResult;
/** The progress sink of a verb: notes and failures. */
interface Report { note(text: string): void; bad(text: string): void }

const AGE_VERSION = 'v1.2.1';
const AGE_URL = `https://github.com/FiloSottile/age/releases/download/${AGE_VERSION}/age-${AGE_VERSION}-linux-amd64.tar.gz`;
/** sha256 of the official linux/amd64 archive of AGE_VERSION. */
const AGE_SHA256 = '7df45a6cc87d4da11cc03a539a7470c15b1041ab2b396af088fe9990f7c79d50';
/** The install command of each package manager installAge detects; a refusal names them for a host it cannot install on. */
export const AGE_INSTALL: Record<string, string> = { dnf: 'sudo -n dnf install -y age', yum: 'sudo -n yum install -y age', apk: 'sudo -n apk add age', 'apt-get': 'sudo -n apt-get install -y age' };

/** The user-owned folder installAgeForUser installs into, as a shell word ($HOME expands on the server). */
export const USER_AGE_DIR = '$HOME/.local/share/starci/bin';
/** The shell line that makes USER_AGE_DIR visible after PATH, so an `age` already on PATH is preferred. */
export const USER_AGE_PATH = `PATH="$PATH:${USER_AGE_DIR}"; export PATH`;

/**
 * The no-sudo install of the official static age into USER_AGE_DIR: downloaded to a private temporary folder, its sha256 checked against the pin
 * before it is extracted, then copied with mode 0755. Linux x86_64 only (the one pinned archive). `url` and `sha256` are parameters for the spec only.
 */
export const userAgeInstallScript = (url = AGE_URL, sha256 = AGE_SHA256): string => [
  'set -eu',
  'arch="$(uname -m)"',
  'case "$arch" in x86_64|amd64) ;; *) echo "no pinned age archive for $arch (the pin is linux-amd64)" >&2; exit 1 ;; esac',
  `dir="${USER_AGE_DIR}"`,
  'tmp="$(mktemp -d)"',
  'trap \'rm -rf "$tmp"\' EXIT',
  `if command -v curl >/dev/null 2>&1; then curl -fsSL -o "$tmp/age.tgz" ${url}; elif command -v wget >/dev/null 2>&1; then wget -q -O "$tmp/age.tgz" ${url}; else echo "neither curl nor wget is on the server" >&2; exit 1; fi`,
  `echo "${sha256}  $tmp/age.tgz" | sha256sum -c - >/dev/null || { echo "the age archive does not match its pinned sha256: nothing was installed" >&2; exit 1; }`,
  'tar -xzf "$tmp/age.tgz" -C "$tmp"',
  'mkdir -p "$dir"',
  'install -m 0755 "$tmp/age/age" "$tmp/age/age-keygen" "$dir/"',
].join('\n');

const STATIC_INSTALL = [
  'set -e',
  'tmp="$(mktemp -d)"',
  'trap \'rm -rf "$tmp"\' EXIT',
  `curl -fsSL -o "$tmp/age.tgz" ${AGE_URL}`,
  `echo "${AGE_SHA256}  $tmp/age.tgz" | sha256sum -c -`,
  'tar -xzf "$tmp/age.tgz" -C "$tmp"',
  'sudo -n install -m 0755 "$tmp/age/age" "$tmp/age/age-keygen" /usr/local/bin/',
  // sudo's secure_path (AlmaLinux 10, RHEL) leaves /usr/local/bin out: a link in /usr/bin makes both tools visible to the deploy
  // user and to root alike; an existing /usr/bin tool (a packaged age) is kept.
  'for b in age age-keygen; do if [ ! -e "/usr/bin/$b" ]; then sudo -n ln -s "/usr/local/bin/$b" "/usr/bin/$b"; fi; done',
].join('; ');

const packageManager = (run: Run): string => run('for m in dnf yum apk apt-get; do command -v $m >/dev/null 2>&1 && echo $m && break; done').stdout.trim();
/**
 * Both tools, as the deploy user and, where passwordless sudo exists, as root: an install the root PATH cannot see is not taken
 * for present.
 */
const PRESENT = 'command -v age >/dev/null 2>&1 && command -v age-keygen >/dev/null 2>&1 && { [ "$(id -u)" -eq 0 ] || ! sudo -n true 2>/dev/null || sudo -n sh -c \'command -v age >/dev/null 2>&1 && command -v age-keygen >/dev/null 2>&1\'; }';
const present = (run: Run): boolean => run(PRESENT).status === 0;

/** Installs age when it is missing; reports through `report`. */
export function installAge(run: Run, report: Report): void {
  if (present(run)) return;
  const manager = packageManager(run);
  let failure = 'no package manager (dnf, yum, apk, apt-get) found';
  const installCommand = Object.hasOwn(AGE_INSTALL, manager) ? AGE_INSTALL[manager] : undefined;
  if (installCommand !== undefined) {
    const packaged = run(installCommand);
    if (packaged.status === 0 && present(run)) { report.note(`installed age with ${manager}`); return; }
    failure = `${manager} could not install age: ${firstLine(packaged.stderr)}`;
  }
  const fetched = run(STATIC_INSTALL);
  if (fetched.status === 0 && present(run)) report.note(`installed the official static age ${AGE_VERSION} (sha256 verified) into /usr/local/bin, linked from /usr/bin; ${failure}`);
  else report.bad(`cannot install age (${failure}); the static install failed too: ${firstLine(fetched.stderr)} (needs passwordless sudo once, or install age by hand)`);
}

/** age as the deploy user: on PATH, or in USER_AGE_DIR after PATH. */
const USER_PRESENT = `${USER_AGE_PATH}; command -v age >/dev/null 2>&1`;

/**
 * Makes `age` usable by the deploy user without root: one already on PATH (or in USER_AGE_DIR from an earlier run) is kept, else the pinned static
 * release is installed into USER_AGE_DIR. Never calls sudo. The caller runs age with USER_AGE_PATH applied.
 */
export function installAgeForUser(run: Run, report: Report): void {
  if (run(USER_PRESENT).status === 0) return;
  const fetched = run('bash -s', { input: userAgeInstallScript() });
  if (fetched.status === 0 && run(USER_PRESENT).status === 0) report.note(`installed the official static age ${AGE_VERSION} (sha256 verified) into ${USER_AGE_DIR}, no sudo`);
  else report.bad(`cannot install age without sudo into ${USER_AGE_DIR}: ${firstLine(fetched.stderr) || 'still missing'}`);
}
