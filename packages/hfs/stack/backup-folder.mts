// backup-folder.mts - where the backups of a Swarm unit lie on the manager, and what is said when they cannot be written there: one home for the
// default folder, for the early check of `prepare` and `doctor`, and for the words of STACK_DEPLOY_BACKUP_FAILED. The default lies under the
// releases base, which the deploy user owns (`prepare` checks and creates it), so a unit that declares no `deploy.backup.dir` needs no root.
// Nothing a server printed reaches a person but a line that can hold no secret (safeLine).
import type { DeployConfig } from './config.mjs';
import { shellQuote } from './remote.mjs';
import type { Runner } from './remote.mjs';

/** What tells where the backups of a unit lie. */
export type Where = Pick<DeployConfig, 'stack'> & Partial<Pick<DeployConfig, 'remote' | 'backup'>>;

/** The releases base of a unit on its manager. */
export const releasesBase = (config: Where): string => config.remote?.releasesBase ?? `/srv/${config.stack}`;

/** The folder of the unit's backups: `deploy.backup.dir`, else `backups` under the releases base. */
export const backupBase = (config: Where): string => config.backup?.dir ?? `${releasesBase(config)}/backups`;

/** Why a backup cannot be written: the closed words the db-dump operation and the folder check print. */
export const BACKUP_CAUSES = Object.freeze(['no-folder', 'not-a-folder', 'not-writable', 'disk-full', 'no-age', 'dump', 'pack', 'encrypt'] as const);
export type BackupCause = (typeof BACKUP_CAUSES)[number];

/** What a refusal is told from: the folder, the user of the connection and the environment of the unit. */
export interface BackupPlace { dir: string; user: string; env: string }

/** The cause and what mends it, in words a person can act on. */
export function backupWords(cause: BackupCause, { dir, user, env }: BackupPlace): string {
  const prepare = `starci app stack prepare --env ${env} --execute`;
  const declare = 'declare deploy.backup.dir in application-stacks.yaml as a folder that user can write';
  const words: Record<BackupCause, string> = {
    'no-folder': `the backup folder ${dir} does not exist and the user ${user} cannot make it: run ${prepare}, or ${declare}`,
    'not-a-folder': `the backup folder ${dir} is not a folder: move that file away, or ${declare}`,
    'not-writable': `the backup folder ${dir} is not writable by the user ${user}: give it to that user once (sudo chown ${user} ${dir}), or ${declare}`,
    'disk-full': `the disk of the backup folder ${dir} is full: free space there, or declare deploy.backup.dir on a disk with room`,
    'no-age': `age is not installed for the user ${user}: ${prepare} installs it`,
    dump: `the dump command failed (pg_dumpall, pg_dump or psql in the database container): check the database service and its log (starci app stack doctor --env ${env})`,
    pack: `the dump could not be packed into an archive in ${dir}: check the free space and the rights of the user ${user} there`,
    encrypt: `age could not encrypt the dump in ${dir}: check the recipients of .sops.yaml and deploy.remote.serverRecipient`,
  };
  return words[cause];
}

/** The complaints of a shell or a tool that hold a path or a command name only. */
const SAFE_ENDINGS = 'Permission denied|No such file or directory|No space left on device|Read-only file system|Not a directory|File exists|Disk quota exceeded|command not found|not found';
/** A whole line of plain words and paths that ends in one of them: no `@`, `=`, `?` or `%`, so no URL with a password and no assignment passes. */
const SAFE_LINE = new RegExp(String.raw`^[A-Za-z0-9 ._/:'"\u2018\u2019()-]{0,200}(?:${SAFE_ENDINGS})$`, 'u');

/** The first line a server printed on stderr, when it can hold no secret; null otherwise. */
export function safeLine(stderr: string): string | null {
  const first = stderr.split('\n').map((line) => line.trim()).find(Boolean) ?? '';
  return SAFE_LINE.test(first) ? first : null;
}

/** The `key=value` lines of an answer, the only part of it that is read. */
const fields = (stdout: string): Record<string, string> => Object.fromEntries(stdout.split('\n').map((line) => /^([a-z]+)=([A-Za-z0-9._@-]{1,64})$/u.exec(line.trim())).flatMap((found) => (found ? [[found[1] as string, found[2] as string]] : [])));

/** The cause and the user a failed db-dump printed; each is null when it printed none. */
export function dumpFailure(stdout: string): { cause: BackupCause | null; user: string | null } {
  const { cause, user } = fields(stdout);
  return { cause: BACKUP_CAUSES.find((known) => known === cause) ?? null, user: user ?? null };
}

/** `ready` is a folder that took a file just now; `absent` one the user can still make. */
export type FolderState = 'ready' | 'absent' | BackupCause;

/** Tries the folder as the dump will use it: a file is made and removed in it; an absent one is judged by its nearest existing parent. */
const probe = (dir: string): string => [
  `d=${shellQuote(dir)}`, 'echo "user=$(id -un)"', 'command -v age >/dev/null 2>&1 && echo age=yes || echo age=no',
  'if [ -e "$d" ]; then if [ ! -d "$d" ]; then echo state=not-a-folder; elif t=$(mktemp "$d/.probe.XXXXXX" 2>/dev/null); then rm -f "$t"; echo state=ready; elif [ "$(df -Pk "$d" | tail -n 1 | { read -r _ _ _ free _; echo "$free"; })" = 0 ]; then echo state=disk-full; else echo state=not-writable; fi',
  'else p="$d"; while [ ! -e "$p" ]; do p=$(dirname "$p"); done; if [ -d "$p" ] && [ -w "$p" ]; then echo state=absent; else echo state=no-folder; fi; fi',
].join('; ');

/** What the manager says of one backup folder; null when it cannot be read. */
export function readFolder(run: Runner, dir: string): { state: FolderState; user: string; age: boolean } | null {
  const answer = run(probe(dir));
  const { state, user, age } = fields(answer.stdout);
  const known = (['ready', 'absent', ...BACKUP_CAUSES] as const).find((entry) => entry === state);
  return answer.status === 0 && known && user ? { state: known, user, age: age === 'yes' } : null;
}
