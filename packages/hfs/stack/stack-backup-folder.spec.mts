// Why a backup could not be written (backup-folder.mts): each cause the db-dump operation names becomes words with the folder, the user and the
// mend; a server's own line passes only when it can hold no secret; `prepare` and `doctor` say the same words from a probe of the folder. The
// operation and the probe also run for real under bash, with doubles for id, age, df and docker, where bash exists.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { readPath, withPath } from '../runtime/scripts/lib/env.mjs';
import { BACKUP_CAUSES, backupBase, backupWords, readFolder, safeLine } from './backup-folder.mjs';
import { managerBackup } from './manager-backup.mjs';
import { doctorHost } from './prepare.mjs';
import type { DeployConfig } from './config.mjs';
import type { StackContext } from './context.mjs';
import type { RemoteResult, Runner } from './remote.mjs';

const CTX = {} as unknown as StackContext; // reason: an ungated context; the backup reads only env
const CONTAINER = 'abcdef012345';
const URL = 'postgresql://appowner@127.0.0.1:5432/appdb';
const RECIPIENT = `age1${'q'.repeat(58)}`;
const AT = '2026-10-31T10:00:00.000Z';
const configOf = (dir: string | null): DeployConfig => ({ stack: 'shop', project: 'shop', env: 'production', backup: dir === null ? null : { image: 'x', keepDays: 1, dir, volumes: [] } }) as unknown as DeployConfig; // reason: the backup reads these fields only

const refusalOf = async (answer: RemoteResult): Promise<string> => {
  const run = (() => answer) as unknown as Runner; // reason: the dump is the first command and it fails
  try { await managerBackup(CTX, configOf(null), { run, container: CONTAINER, url: URL, recipients: [RECIPIENT], at: AT }); } catch (error) { return (error as Error).message; }
  return assert.fail('the backup did not fail');
};

test('the default folder lies under the releases base and a declared one wins', () => {
  assert.equal(backupBase({ stack: 'shop' }), '/srv/shop/backups');
  assert.equal(backupBase(configOf('/mnt/backups')), '/mnt/backups');
});

test('every named cause becomes words with the folder or the step, and what mends it', async () => {
  for (const cause of BACKUP_CAUSES) {
    const message = await refusalOf({ status: 1, stdout: `user=deploy\ncause=${cause}\n`, stderr: '' });
    assert.equal(message, `STACK_DEPLOY_BACKUP_FAILED: ${backupWords(cause, { dir: '/srv/shop/backups/db', user: 'deploy', env: 'production' })}; other output withheld`);
  }
  assert.match(backupWords('not-writable', { dir: '/srv/shop/backups', user: 'deploy', env: 'production' }), /\/srv\/shop\/backups is not writable by the user deploy: .*sudo chown deploy .*deploy\.backup\.dir/u);
});

test('a line of the server passes only when it can hold no secret; else the step and the exit code are told', async () => {
  for (const line of ['mkdir: cannot create directory \u2018/var/backups/shop\u2019: Permission denied', 'sh: 1: age: not found', 'tar: /srv/x: No space left on device']) assert.equal(safeLine(`${line}\nmore`), line);
  for (const line of ['pg_dump: password for appowner s3cret', 'postgresql://a:s3cret@h/db: not found', 'PGPASSWORD=s3cret: command not found', '']) assert.equal(safeLine(line), null, line);
  const old = await refusalOf({ status: 1, stdout: '', stderr: 'mkdir: cannot create directory \'/x\': Permission denied' });
  assert.match(old, /into \/srv\/shop\/backups\/db ended with exit 1; the manager said: mkdir: .*Permission denied$/u);
  const hidden = await refusalOf({ status: 2, stdout: 'cause=rm\nuser=$(x)', stderr: 'password s3cret rejected' });
  assert.match(hidden, /ended with exit 2; other output withheld$/u);
  assert.ok(!hidden.includes('s3cret'));
});

/** A runner that answers the folder probe with `state` and every other command of the doctor with a healthy manager. */
const managerWith = (state: string, age = 'yes'): Runner => Object.assign(((command: string): RemoteResult => {
  const stdout = command.includes('.probe.') ? `user=deploy\nage=${age}\nstate=${state}\n` : command.includes('.Swarm') ? 'active true' : command.startsWith('if [ ! -d ') ? 'writable' : command.includes('df -Pk') ? '/var/lib/docker\nh\nfs 1 1 99999999 1% /\n' : '';
  return { status: 0, stdout, stderr: '' };
}) as Runner, { cleanup: () => undefined, notes: [] });

test('doctor says before a deploy what the deploy would say, and passes a folder that is ready or can be made', async () => {
  const config = { ...configOf(null), volumes: [], ingress: null, remote: { host: 'vps', releasesBase: null } } as unknown as DeployConfig; // reason: the checks read these fields only
  const linesOf = async (run: Runner) => (await doctorHost(CTX, config, {}, { ssh: run })).lines.filter((line) => /backup folder|age is/u.test(line));
  assert.deepEqual(await linesOf(managerWith('ready')), ['ok    backup folder /srv/shop/backups takes a file of the user deploy', 'ok    backup folder /srv/shop/backups/db takes a file of the user deploy']);
  assert.ok((await linesOf(managerWith('absent'))).every((line) => line.startsWith('ok    ') && line.includes('can make it')));
  const bad = await linesOf(managerWith('not-writable', 'no'));
  assert.ok(bad.includes(`FAIL  ${backupWords('not-writable', { dir: '/srv/shop/backups/db', user: 'deploy', env: 'production' })}`), bad.join('\n'));
  assert.equal(bad.filter((line) => line.includes('age is not installed')).length, 1);
});

const hasBash = spawnSync('bash', ['-c', 'true']).status === 0;
const posix = (file: string) => (process.platform === 'win32' ? file.replace(/^([A-Za-z]):/u, (_all, drive: string) => `/${drive.toLowerCase()}`) : file).split(path.sep).join('/');

/** A scratch manager on bash: a login that is not root, a docker whose tools fail on demand, an age that can be absent or fail, a df that can be full. */
const DOUBLES = {
  id: 'echo deploy',
  docker: '[ -z "$FAKE_FAIL" ] || { echo "pg_dump: password s3cret" >&2; exit 1; }; echo "[]"',
  age: '[ -z "$FAKE_AGE_FAIL" ] || exit 1; while [ $# -gt 0 ]; do if [ "$1" = -o ]; then echo age > "$2"; fi; shift; done',
  df: 'echo head; echo "fs 100 100 ${FAKE_FREE:-500} 1% /"',
} as const;

test('the operation and the probe name the cause for real', { skip: !hasBash }, async (t) => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-backup-folder-'));
  t.after(() => fs.rmSync(work, { recursive: true, force: true }));
  const bin = path.join(work, 'bin');
  fs.mkdirSync(bin);
  for (const [name, body] of Object.entries(DOUBLES)) fs.writeFileSync(path.join(bin, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  const runnerOf = (extra: NodeJS.ProcessEnv = {}): Runner => ((command: string): RemoteResult => {
    const result = spawnSync('bash', ['-c', command], { encoding: 'utf8', env: { ...withPath(process.env, `${bin}${path.delimiter}${readPath()}`), ...extra }, windowsHide: true });
    return { status: result.status ?? 1, stdout: result.stdout, stderr: result.stderr };
  }) as Runner;
  const failureOf = async (dir: string, extra: NodeJS.ProcessEnv): Promise<string> => {
    try { await managerBackup(CTX, configOf(dir), { run: runnerOf(extra), container: CONTAINER, url: URL, recipients: [RECIPIENT], at: AT }); } catch (error) { return (error as Error).message; }
    return assert.fail('the backup did not fail');
  };
  const dir = posix(path.join(work, 'out'));
  const file = posix(path.join(work, 'file'));
  fs.writeFileSync(path.join(work, 'file'), '');
  const words = (cause: (typeof BACKUP_CAUSES)[number], at: string) => backupWords(cause, { dir: at, user: 'deploy', env: 'production' });
  assert.ok((await failureOf(file, {})).includes(words('no-folder', `${file}/db`)));
  assert.ok((await failureOf(dir, { FAKE_FAIL: '1' })).includes(words('dump', `${dir}/db`)));
  assert.ok((await failureOf(dir, { FAKE_AGE_FAIL: '1' })).includes(words('encrypt', `${dir}/db`)));
  assert.ok((await failureOf(dir, { FAKE_FAIL: '1', FAKE_FREE: '0' })).includes(words('disk-full', `${dir}/db`)));
  assert.deepEqual(fs.readdirSync(path.join(work, 'out', 'db')), [], 'no partial or plaintext is left');
  assert.deepEqual(readFolder(runnerOf(), dir), { state: 'ready', user: 'deploy', age: true });
  assert.deepEqual(readFolder(runnerOf(), `${dir}/later/db`)?.state, 'absent');
  assert.deepEqual(readFolder(runnerOf(), file)?.state, 'not-a-folder');
  assert.deepEqual(readFolder(runnerOf(), `${file}/db`)?.state, 'no-folder');
  assert.deepEqual(fs.readdirSync(path.join(work, 'out')), ['db'], 'the probe removes its file');
});
