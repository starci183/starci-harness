// dev-services.mts - the upgrade `starci app sync` makes to an existing app's dev environment so it holds the dev services of the starter and their
// ports follow the role table of its base port (R389, PROJECT-STACKS-10, stack-base-port.mts). For every docker-compose environment that declares
// `local.basePort`:
//   - the database, `mail` and `mailui` ports move onto their compose slots (base+90, base+91, base+92) when the slot is free;
//   - an environment that runs no object store gains the `storage` service (the digest-pinned StarCi MinIO) and `storage-init` (the digest-pinned StarCi mc
//     mirroring `statics/` read-only): its two ports, the service the verbs start, the least grant of the `storage` member's two keys (its root credentials),
//     the api's STORAGE_ENDPOINT on the new port, a `storage-live` readiness probe and the console origin, and the services and volume in the first compose file.
// Nothing else of either file changes: the edits are line edits of the block YAML the starter writes, every other byte (comments, order, layout)
// kept. A shape the edits cannot place (a flow mapping, no custody of the `storage` member) is named as a notice and left to the owner.
import fs from 'node:fs';
import path from 'node:path';
import { parseYaml } from '../runtime/engine/yaml.mjs';
import { isPlainObject as plain } from '../runtime/engine/plain-object.mjs';
import { COMPOSE_ROLES, composePort, type ComposeRole } from '../runtime/scripts/hfs/stack-base-port.mjs';
import type { DeclarationEdit } from './declared-sides.mjs';
import { MC_IMAGE, STORAGE_IMAGE } from '../db/image.mjs';
import { staticsFilesOnDisk, storageNeed } from '../runtime/scripts/lib/storage-need.mjs';
import { isUnitId, unitSlug } from '../runtime/scripts/lib/stack-units.mjs';

export { STORAGE_IMAGE };

const STACK_FILE = '.starcistacks/application-stacks.yaml';
const NAME = /^[a-z][a-z0-9-]*$/u;
/** The readiness probe of the direct MinIO server container. */
const STORAGE_HEALTHCHECK = '["CMD", "wget", "-q", "-T", "5", "-O", "/dev/null", "http://127.0.0.1:9000/minio/health/ready"]';
/** The repository of an object store a compose service already runs: the StarCi MinIO or the upstream one. */
const OBJECT_STORE = /(?:^|\/)minio(?::|@|$)/u;

/** The edits and the notices of the upgrade: what changes, and what the owner places by hand. */
const readJsonText = (text: string | null): unknown => { try { return text === null ? null : JSON.parse(text); } catch { return null; } };

export interface DevServicesUpgrade { edits: DeclarationEdit[]; notices: string[] }

type Lines = string[];
const indentOf = (line: string): number => /^ */u.exec(line)?.[0].length ?? 0;
const meaningful = (line: string): boolean => line.trim() !== '' && !line.trim().startsWith('#');

/** The lines [from, to) of the child `key:` of the block that starts after `start` and holds its children at `indent`; null when absent. */
function child(lines: Lines, start: number, end: number, indent: number, key: string): { at: number; end: number } | null {
  const pattern = new RegExp(`^ {${indent}}${key.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')}:(?:\\s|$)`, 'u');
  for (let index = start; index < end; index += 1) {
    const line = lines[index] ?? '';
    if (!pattern.test(line)) continue;
    let stop = index + 1;
    while (stop < end && (!meaningful(lines[stop] ?? '') || indentOf(lines[stop] ?? '') > indent)) stop += 1;
    while (stop > index + 1 && !meaningful(lines[stop - 1] ?? '')) stop -= 1;
    return { at: index, end: stop };
  }
  return null;
}

/** The index after the last line of a block list or mapping that opens at `block.at`, and the indent of its items; null when the block is a flow value. */
function blockTail(lines: Lines, block: { at: number; end: number }): { insertAt: number; indent: string } | null {
  if (/:\s*\S/u.test((lines[block.at] ?? '').replace(/#.*$/u, ''))) return null;
  const item = lines.slice(block.at + 1, block.end).find(meaningful);
  const indent = item === undefined ? ' '.repeat(indentOf(lines[block.at] ?? '') + 2) : ' '.repeat(indentOf(item));
  return { insertAt: block.end, indent };
}

/** The two keys of the `storage` member the custody creates: the access key id and the secret key. */
function storageKeys(local: Record<string, unknown>): { id: string; secret: string } | null {
  const keys = (Array.isArray(local.custody) ? local.custody : [])
    .filter((entry): entry is Record<string, unknown> => plain(entry) && entry.member === 'storage' && typeof entry.key === 'string')
    .map((entry) => String(entry.key));
  const secret = keys.find((key) => key.includes('SECRET'));
  const id = keys.find((key) => key !== secret);
  return secret !== undefined && id !== undefined ? { id, secret } : null;
}

/** The one-shot `storage-init` compose service that mirrors public media from `/statics` into the dev bucket. */
export function storageInitService(keys: { id: string; secret: string }, bucket: string): string[] {
  return [
    '  storage-init:',
    `    image: ${MC_IMAGE}`,
    '    depends_on:',
    '      storage:',
    '        condition: service_healthy',
    '    restart: "no"',
    '    user: "10001:10001"',
    '    read_only: true',
    '    cap_drop: [ALL]',
    '    security_opt: ["no-new-privileges:true"]',
    '    tmpfs: ["/tmp:mode=1777,size=288m"]',
    '    volumes:',
    '      - ${STACK_GRANT_STORAGE}:/run/secrets:ro',
    '      - ../../../../../statics:/statics:ro',
    '    environment:',
    `      MINIO_ROOT_USER_FILE: /run/secrets/${keys.id}`,
    `      MINIO_ROOT_PASSWORD_FILE: /run/secrets/${keys.secret}`,
    `      STATICS_BUCKET: ${bucket}`,
    '      STATICS_PREFIX: statics',
    '      STATICS_PUBLIC: download',
    '    entrypoint: ["/bin/sh", "-ec"]',
    '    command:',
    '      - |',
    '        set -eu -o pipefail',
    '        umask 077',
    '        export MC_CONFIG_DIR=/tmp/.mc',
    '        : "$${STATICS_BUCKET:?}" "$${STATICS_PREFIX:?}" "$${STATICS_PUBLIC:?}"',
    '        case "$$STATICS_PREFIX" in *[!a-z0-9-/]*) exit 1 ;; esac',
    '        case "$$STATICS_PUBLIC" in download|none) ;; *) exit 1 ;; esac',
    '        mkdir -p /tmp/media',
    '        cd /statics',
    "        find . -name '.?*' -prune -o -type f \\( -name '*.png' -o -name '*.jpg' -o -name '*.jpeg' -o -name '*.webp' -o -name '*.avif' -o -name '*.gif' -o -name '*.svg' -o -name '*.mp4' -o -name '*.webm' \\) -print0 |",
    "          while IFS= read -r -d '' file; do",
    '            mkdir -p "/tmp/media/$${file%/*}"',
    '            cp "$$file" "/tmp/media/$$file"',
    '          done',
    '        cd /tmp/media',
    '        find . -type f -exec sha256sum {} + > /tmp/statics.entries',
    "        digest=$$(LC_ALL=C sort /tmp/statics.entries | sha256sum | cut -d' ' -f1)",
    '        mc alias set store http://storage:9000 "$$(cat "$$MINIO_ROOT_USER_FILE")" "$$(cat "$$MINIO_ROOT_PASSWORD_FILE")" >/dev/null',
    '        bucket="store/$$STATICS_BUCKET"',
    '        marker="$$bucket/.starci/statics.sha256"',
    '        target="$$bucket/$$STATICS_PREFIX/"',
    '        mc mb --ignore-existing "$$bucket" >/dev/null',
    '        current=',
    '        if mc stat "$$marker" >/dev/null 2>&1; then current=$$(mc cat "$$marker"); fi',
    '        if [ "$$current" != "$$digest" ]; then',
    '          if [ -s /tmp/statics.entries ]; then',
    '            mc mirror --overwrite --quiet /tmp/media "$$target"',
    '          fi',
    '          printf \'%s\\n\' "$$digest" | mc pipe "$$marker" >/dev/null',
    '        fi',
    '        mc anonymous set "$$STATICS_PUBLIC" "$$target" >/dev/null',
  ];
}

/** The compose services of the starter's dev object store (`storage` and `storage-init`), as the lines of a block under `services:`. */
function storageService(keys: { id: string; secret: string }, bucket: string): string[] {
  return [
    '  storage:',
    `    image: ${STORAGE_IMAGE}`,
    '    environment:',
    `      MINIO_ROOT_USER_FILE: /run/secrets/${keys.id}`,
    `      MINIO_ROOT_PASSWORD_FILE: /run/secrets/${keys.secret}`,
    '    ports:',
    '      - "127.0.0.1:${STACK_PORT_STORAGE}:9000"',
    '      - "127.0.0.1:${STACK_PORT_STORAGE_CONSOLE}:9001"',
    '    volumes:',
    '      - storage-data:/data',
    '      - ${STACK_GRANT_STORAGE}:/run/secrets:ro',
    '    healthcheck:',
    `      test: ${STORAGE_HEALTHCHECK}`,
    '      interval: 5s',
    '      timeout: 5s',
    '      retries: 30',
    '      start_period: 10s',
    '    restart: unless-stopped',
    ...storageInitService(keys, bucket),
  ];
}

/** The compose text with `storage` and `storage-init` before the first top-level key after `services:` and `storage-data` among its volumes. */
function composeWithStorage(text: string, keys: { id: string; secret: string }, bucket: string): string {
  const newline = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.split(/\r?\n/u);
  if (lines.at(-1) === '') lines.pop();
  const services = lines.findIndex((line) => /^services:\s*$/u.test(line));
  let after = lines.findIndex((line, index) => index > services && /^[A-Za-z]/u.test(line));
  if (after < 0) after = lines.length;
  while (after > services + 1 && !meaningful(lines[after - 1] ?? '')) after -= 1;
  lines.splice(after, 0, ...storageService(keys, bucket));
  const volumes = lines.findIndex((line) => /^volumes:\s*$/u.test(line));
  if (volumes < 0) lines.push('volumes:', '  storage-data: {}');
  else {
    let end = volumes + 1;
    while (end < lines.length && (!meaningful(lines[end] ?? '') || indentOf(lines[end] ?? '') > 0)) end += 1;
    while (end > volumes + 1 && !meaningful(lines[end - 1] ?? '')) end -= 1;
    lines.splice(end, 0, '  storage-data: {}');
  }
  return `${lines.join(newline)}${newline}`;
}

/** The project name of the app: hfs.json, else the compose project name (`<project>-<env>-<stack>`, the unit's slug). */
function projectOf(read: (relative: string) => string | null, environment: string, compose: string | null): string {
  try { const name = (JSON.parse(read('hfs.json') ?? 'null') as { project?: unknown } | null)?.project; if (typeof name === 'string' && NAME.test(name)) return name; } catch { /* the compose name decides */ }
  const named = /^name:\s*(\S+)\s*$/mu.exec(compose ?? '')?.[1] ?? 'app';
  const slug = unitSlug(environment);
  return named.endsWith(`-${slug}`) ? named.slice(0, -slug.length - 1) : named;
}

/**
 * Converges an existing `storage` compose service without `storage-init` to the direct pinned MinIO image plus a one-shot `storage-init` service.
 * Returns null when `storage` is absent, is not MinIO, or `storage-init` already exists alongside a build-free `storage`.
 */
export function composeWithStorageInit(text: string, keys: { id: string; secret: string }, bucket: string): string | null {
  const newline = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.split(/\r?\n/u);
  const services = child(lines, 0, lines.length, 0, 'services');
  const block = services && child(lines, services.at + 1, services.end, 2, 'storage');
  if (!services || !block) return null;
  const initBlock = child(lines, services.at + 1, services.end, 2, 'storage-init');
  const buildBlock = child(lines, block.at + 1, block.end, 4, 'build');
  if (initBlock && !buildBlock) return null;
  const imageAt = lines.findIndex((line, i) => i > block.at && i < block.end && /^ {4}image:\s*\S/u.test(line));
  const imageValue = imageAt >= 0 ? (lines[imageAt] ?? '').replace(/^\s*image:\s*/u, '').split('@')[0] ?? '' : '';
  if (!buildBlock && (imageAt < 0 || !OBJECT_STORE.test(imageValue))) return null;
  const test = lines.findIndex((line, i) => i > block.at && i < block.end && /^ {6}test:/u.test(line));
  if (test < 0) return null;
  const edits: Array<{ at: number; remove: number; lines: string[] }> = [];
  if (!initBlock) edits.push({ at: block.end, remove: 0, lines: storageInitService(keys, bucket) });
  edits.push({ at: test, remove: 1, lines: [`      test: ${STORAGE_HEALTHCHECK}`] });
  const command = lines.findIndex((line, i) => i > block.at && i < block.end && /^ {4}command:/u.test(line));
  if (command >= 0) edits.push({ at: command, remove: 1, lines: [] });
  for (let i = block.at + 1; i < block.end; i += 1) {
    if (/^ {6}STATICS_(?:BUCKET|PREFIX|PUBLIC):/u.test(lines[i] ?? '')) edits.push({ at: i, remove: 1, lines: [] });
  }
  if (imageAt >= 0) edits.push({ at: imageAt, remove: 1, lines: [`    image: ${STORAGE_IMAGE}`] });
  if (buildBlock) edits.push({ at: buildBlock.at, remove: buildBlock.end - buildBlock.at, lines: imageAt >= 0 ? [] : [`    image: ${STORAGE_IMAGE}`] });
  for (const edit of edits.sort((a, b) => b.at - a.at)) lines.splice(edit.at, edit.remove, ...edit.lines);
  return lines.join(newline);
}

/** The compose service of the environment that already runs an object store (its image is MinIO), named with its image; null when none does. */
function runsObjectStore(envDir: string, files: readonly string[]): string | null {
  for (const relative of files) {
    let doc: unknown;
    try { doc = parseYaml(fs.readFileSync(path.join(envDir, relative), 'utf8')); } catch { continue; }
    const services = plain(doc) && plain(doc.services) ? doc.services : {};
    for (const [name, spec] of Object.entries(services)) if (plain(spec) && (name === 'storage' || (typeof spec.image === 'string' && OBJECT_STORE.test(spec.image.split('@')[0] ?? '')))) return `the compose service ${name} (${typeof spec.image === 'string' ? spec.image.split('@')[0] : 'built'})`;
  }
  return null;
}

/**
 * The upgrade of the dev environments of the app at `root`: the edits of the stack declaration and its compose files, and the notices of what was
 * left. `read(path)` gives a file's text as earlier edits of this sync leave it (the declared sides edit the same declaration first).
 */
export function devServicesUpgrade(root: string, read: (relative: string) => string | null = (relative) => { try { return fs.readFileSync(path.join(root, relative), 'utf8'); } catch { return null; } }): DevServicesUpgrade {
  const out: DevServicesUpgrade = { edits: [], notices: [] };
  const text = read(STACK_FILE);
  if (text === null) return out;
  let doc: unknown;
  try { doc = parseYaml(text); } catch { return out; }
  const environments = plain(doc) && plain(doc.environments) ? doc.environments : {};
  const newline = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.split(/\r?\n/u);
  const reasons: string[] = [];
  for (const [environment, spec] of Object.entries(environments)) {
    const top = child(lines, 0, lines.length, 0, 'environments');
    if (!isUnitId(environment) || !plain(spec) || spec.runtime !== 'docker-compose' || !plain(spec.local)) continue;
    const local = spec.local;
    const at = `${STACK_FILE} environments.${environment}.local`;
    if (!Number.isInteger(local.basePort)) { out.notices.push(`notice: ${at} declares no basePort: its compose ports are not derived and no dev service is added; declare the project base port, then run starci app sync --execute again (R389, PROJECT-STACKS-10)`); continue; }
    const base = local.basePort as number;
    const ports = plain(local.ports) ? local.ports : {};
    const envBlock = top && child(lines, top.at + 1, top.end, 2, environment);
    const localBlock = envBlock && child(lines, envBlock.at + 1, envBlock.end, 4, 'local');
    const portsBlock = localBlock && child(lines, localBlock.at + 1, localBlock.end, 6, 'ports');
    const portsTail = portsBlock && blockTail(lines, portsBlock);
    if (!localBlock || !portsBlock || !portsTail) { out.notices.push(`notice: ${at}.ports is not a block mapping the upgrade can edit: place the compose ports by the role table of PROJECT-STACKS-10 by hand`); continue; }
    const taken = (port: number, except: string): string | undefined => Object.entries(ports).find(([name, value]) => name !== except && value === port)?.[0];
    const database = plain(local.database) && typeof local.database.port === 'string' ? local.database.port : 'db';
    for (const [role, name] of [['db', database], ['mail', 'mail'], ['mailui', 'mailui']] as Array<[ComposeRole, string]>) {
      if (!Object.hasOwn(ports, name)) continue;
      const want = composePort(base, role);
      if (ports[name] === want) continue;
      const holder = taken(want, name);
      if (holder !== undefined) { out.notices.push(`notice: ${at}.ports.${name} stays ${String(ports[name])}: its slot ${want} (basePort + ${COMPOSE_ROLES[role]}) is the port of ${holder}`); continue; }
      const index = lines.findIndex((line, i) => i > portsBlock.at && i < portsBlock.end && new RegExp(`^ +${name}:\\s*${String(ports[name])}\\s*(?:#.*)?$`, 'u').test(line));
      if (index < 0) { out.notices.push(`notice: ${at}.ports.${name} is not a plain line the upgrade can edit: set it to ${want} by hand`); continue; }
      lines[index] = (lines[index] ?? '').replace(new RegExp(`(:\\s*)${String(ports[name])}`, 'u'), `$1${want}`);
      ports[name] = want;
      reasons.push(`${environment} ${name} ${want}`);
    }
    const files = (Array.isArray(spec.composeFiles) ? spec.composeFiles : []).filter((file): file is string => typeof file === 'string' && !path.isAbsolute(file) && !file.split(/[\\/]/u).includes('..'));
    const envDir = path.join(root, '.starcistacks', environment);
    const projectName = projectOf(read, environment, null);
    const keys = storageKeys(local);
    const needed = storageNeed({ staticsFiles: staticsFilesOnDisk(root), packageJson: readJsonText(read('package.json')), stack: doc }).needed;
    if (needed && keys !== null) for (const composeFile of files) {
      const composePath = path.posix.join('.starcistacks', environment, composeFile.split(path.sep).join('/'));
      const current = read(composePath);
      const converged = current === null ? null : composeWithStorageInit(current, keys, `${projectName}-${unitSlug(environment)}`);
      if (converged !== null) out.edits.push({ path: composePath, reason: `the dev environment ${environment} runs the pinned MinIO directly and provisions statics/ through storage-init (PROJECT-STATICS-2)`, content: converged });
    }
    if (Object.hasOwn(ports, 'storage')) continue;
    const store = runsObjectStore(envDir, files);
    if (store !== null) { out.notices.push(`notice: ${at} already runs an object store (${store}): no storage service is added`); continue; }
    if (keys === null) { out.notices.push(`notice: ${at}.custody declares no \`storage\` member with an access key and a secret key: the storage service is not added (its root credentials are that member's keys)`); continue; }
    const api = composePort(base, 'storage');
    const console = composePort(base, 'storage-console');
    const clash = taken(api, 'storage') ?? taken(console, 'storage-console');
    if (clash !== undefined) { out.notices.push(`notice: ${at}: the storage slots ${api} and ${console} hold ${clash}: the storage service is not added`); continue; }
    const composeFile = files[0];
    const compose = composeFile === undefined ? null : read(path.posix.join('.starcistacks', environment, composeFile.split(path.sep).join('/')));
    if (composeFile === undefined || compose === null || !/^services:\s*$/mu.test(compose)) { out.notices.push(`notice: ${at}: no compose file with a services block to add the storage service to`); continue; }
    const inserts: Array<{ at: number; lines: string[] }> = [{ at: portsTail.insertAt, lines: [`${portsTail.indent}storage: ${api}`, `${portsTail.indent}storage-console: ${console}`] }];
    const listItem = (key: string, item: string, fallback: boolean): void => {
      const block = child(lines, localBlock.at + 1, localBlock.end, 6, key);
      const tail = block && blockTail(lines, block);
      if (tail) inserts.push({ at: tail.insertAt, lines: [`${tail.indent}- ${item}`] });
      else if (!block && fallback) inserts.push({ at: localBlock.end, lines: [`      ${key}:`, `        - ${item}`] });
      else if (block) out.notices.push(`notice: ${at}.${key} is a flow value: add ${item} by hand`);
    };
    listItem('services', '{name: storage, wait: healthy}', true);
    listItem('grants', `{name: storage, keys: [${keys.id}, ${keys.secret}]}`, true);
    listItem('ready', '{name: storage-live, url: "http://localhost:${port.storage}/minio/health/live"}', false);
    listItem('origins', '{name: storage, url: "http://localhost:${port.storage-console}"}', false);
    for (let index = localBlock.at + 1; index < localBlock.end; index += 1) {
      const line = lines[index] ?? '';
      if (/^\s+STORAGE_ENDPOINT:\s*/u.test(line) && !line.includes('${port.storage}')) lines[index] = line.replace(/(STORAGE_ENDPOINT:\s*).*$/u, '$1"http://127.0.0.1:${port.storage}"');
    }
    for (const insert of inserts.sort((a, b) => b.at - a.at)) lines.splice(insert.at, 0, ...insert.lines);
    const composePath = path.posix.join('.starcistacks', environment, composeFile.split(path.sep).join('/'));
    out.edits.push({ path: composePath, reason: `the dev environment ${environment} gains the storage service, the object store the starter runs (PROJECT-STACKS-10)`, content: composeWithStorage(compose, keys, `${projectOf(read, environment, compose)}-${unitSlug(environment)}`) });
    reasons.push(`${environment} gains the storage service on storage ${api}, storage-console ${console}`);
  }
  if (reasons.length > 0) out.edits.unshift({ path: STACK_FILE, reason: `the dev ports follow the role table of the base port (R389): ${reasons.join('; ')}`, content: lines.join(newline) });
  return out;
}
