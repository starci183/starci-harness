// stack-storage.mts - `stack-storage-missing`: a project ships its own MinIO, in development and in deployment, on ONE condition (contexts/media/statics/storage-condition.yaml):
// it has statics/ (a file other than the .gitkeep starter) or its back end needs object storage (scripts/lib/storage-need.mts: the @starci/object-storage
// dependency, a `storage` custody member, a sealed storage-* secret). No condition met: no MinIO.
//   STACK_STORAGE_MISSING       the condition holds and the dev environment declares no `storage` service (or a Swarm production stack defines none);
//   STACK_STORAGE_IMAGE_SHAPE   `storage` builds an image, runs another image than the digest-pinned StarCi MinIO, or probes `/tmp/statics-ready`; or
//                               `statics/` holds media and the dev compose lacks a valid one-shot `storage-init` service (the digest-pinned StarCi mc,
//                               `restart: "no"`, `depends_on.storage.condition: service_healthy`, read-only `/statics` bind of `statics/`, and valid
//                               `STATICS_BUCKET`, kebab-case `STATICS_PREFIX`, `STATICS_PUBLIC` in `download` or `none`); or `deploy.images.storage` is declared.
import path from 'node:path';
import { isPlainObject as plain } from '../../../engine/plain-object.mjs';
import { MC_IMAGE, STORAGE_IMAGE } from '../../../../db/image.mjs';
import { findStackDeclaration, readDeclaration, STACK_ROOT } from '../../lib/stack-declaration.mjs';
import { STATICS_DIR, storageNeed } from '../../lib/storage-need.mjs';
import { found, readJson } from './read.mjs';
import type { Finding, Parsed, Repo } from './rule-types.mjs';
import { isUnitId } from '../../lib/stack-units.mjs';

const STACK_FILE = `${STACK_ROOT}/application-stacks.yaml`;
const KEBAB_PATH = /^[a-z0-9]+(?:-[a-z0-9]+)*(?:\/[a-z0-9]+(?:-[a-z0-9]+)*)*$/u;
const WHY = '(contexts/media/statics/storage-condition.yaml)';
const map = (value: unknown): Record<string, unknown> => (plain(value) ? value : {});

/** The environment of a compose service as a map, whatever form it is written in (mapping or KEY=VALUE list). */
function environmentOf(service: Record<string, unknown>): Record<string, string> {
  const raw = service.environment;
  if (Array.isArray(raw)) return Object.fromEntries(raw.filter((entry): entry is string => typeof entry === 'string' && entry.includes('=')).map((entry) => [entry.slice(0, entry.indexOf('=')), entry.slice(entry.indexOf('=') + 1)]));
  return Object.fromEntries(Object.entries(map(raw)).map(([key, value]) => [key, String(value ?? '')]));
}

/** The compose services of an environment, with the compose file's folder (app-relative) of each. */
function composeServices(repoRoot: string, environment: string, spec: Parsed): { name: string; service: Record<string, unknown>; dir: string }[] {
  const out: { name: string; service: Record<string, unknown>; dir: string }[] = [];
  for (const relative of Array.isArray(spec.composeFiles) ? spec.composeFiles : []) {
    if (typeof relative !== 'string' || path.isAbsolute(relative) || relative.split(/[\\/]/u).includes('..')) continue;
    const doc = readDeclaration(path.join(repoRoot, STACK_ROOT, environment, relative)).doc;
    const dir = path.posix.dirname(`${STACK_ROOT}/${environment}/${relative.replaceAll('\\', '/')}`);
    for (const [name, service] of Object.entries(map(doc?.services))) if (plain(service)) out.push({ name, service, dir });
  }
  return out;
}

/** True when `service` mounts the app root's `statics/` directory read-only at `/statics`. */
function mountsStaticsReadOnly(service: Record<string, unknown>, dir: string): boolean {
  const volumes = Array.isArray(service.volumes) ? service.volumes : [];
  for (const entry of volumes) {
    if (typeof entry === 'string') {
      const [source = '', target = '', mode = ''] = entry.split(':');
      const resolved = path.posix.normalize(path.posix.join(dir, source.replaceAll('\\', '/'))).replace(/^\.$/u, '');
      if (resolved === STATICS_DIR && target === '/statics' && mode.split(',').includes('ro')) return true;
    } else if (plain(entry) && entry.type === 'bind' && typeof entry.source === 'string') {
      const resolved = path.posix.normalize(path.posix.join(dir, entry.source.replaceAll('\\', '/'))).replace(/^\.$/u, '');
      if (resolved === STATICS_DIR && entry.target === '/statics' && entry.read_only === true) return true;
    }
  }
  return false;
}

function storageProblems(service: Record<string, unknown>): string[] {
  const bad: string[] = [];
  if (service.build !== undefined) bad.push('storage must run the digest-pinned MinIO image directly, with no build block');
  if (service.image !== STORAGE_IMAGE) bad.push(`image must be ${STORAGE_IMAGE}`);
  const probe = JSON.stringify(map(service.healthcheck).test ?? '');
  if (probe.includes('/tmp/statics-ready')) bad.push('healthcheck must probe MinIO directly without /tmp/statics-ready');
  return bad;
}

function initProblems(service: Record<string, unknown>, dir: string, hasStaticsFolder: boolean): string[] {
  const bad: string[] = [];
  if (service.build !== undefined) bad.push('storage-init must run the digest-pinned mc image directly, with no build block');
  if (service.image !== MC_IMAGE) bad.push(`storage-init image must be ${MC_IMAGE}`);
  if (service.restart !== 'no') bad.push('storage-init restart must be "no"');
  const depends = service.depends_on;
  const waitsHealthy = Array.isArray(depends) ? false : map(map(depends).storage).condition === 'service_healthy';
  if (!waitsHealthy) bad.push('storage-init depends_on.storage must wait on service_healthy');
  const env = environmentOf(service);
  if ((env.STATICS_BUCKET ?? '').trim() === '') bad.push('environment STATICS_BUCKET must name the bucket');
  if (!KEBAB_PATH.test(env.STATICS_PREFIX ?? '')) bad.push('environment STATICS_PREFIX must be kebab-case segments (statics)');
  if (!['download', 'none'].includes(env.STATICS_PUBLIC ?? '')) bad.push('environment STATICS_PUBLIC must be download or none');
  if (!mountsStaticsReadOnly(service, dir)) bad.push('volumes must mount the app statics/ directory read-only at /statics');
  if (!hasStaticsFolder) bad.push(`${STATICS_DIR}/ must exist: add ${STATICS_DIR}/.gitkeep`);
  return bad;
}

/** The condition and the declared services of one app, as `stack-storage-missing` judges them. Pure over its inputs. */
export function stackStorageFindings(input: {
  stack: Parsed; packageJson: unknown; staticsFiles: readonly string[];
  compose: (environment: string, spec: Parsed) => { name: string; service: Record<string, unknown>; dir: string }[];
}): Finding[] {
  const { stack, packageJson, staticsFiles, compose } = input;
  if (!plain(stack) || !plain(stack.environments)) return [];
  const need = storageNeed({ staticsFiles, packageJson, stack });
  const media = staticsFiles.some((file) => file.startsWith(`${STATICS_DIR}/`) && file !== `${STATICS_DIR}/.gitkeep` && !/\.ya?ml$/u.test(file));
  const hasFolder = staticsFiles.some((file) => file.startsWith(`${STATICS_DIR}/`));
  const findings: Finding[] = [];
  for (const [environment, spec] of Object.entries(stack.environments)) {
    if (!isUnitId(environment) || !plain(spec)) continue;
    const at = `environments.${environment}`;
    if (spec.runtime === 'docker-compose' && plain(spec.local)) {
      const services = compose(environment, spec);
      const declared = new Set((Array.isArray(spec.local.services) ? spec.local.services : []).flatMap((entry) => (plain(entry) && typeof entry.name === 'string' ? [entry.name] : [])));
      const storage = services.find((entry) => entry.name === 'storage');
      const init = services.find((entry) => entry.name === 'storage-init');
      const present = storage !== undefined || declared.has('storage');
      if (need.needed && !present) findings.push(found('STACK_STORAGE_MISSING', STACK_FILE, `${at}: ${need.statics ? 'statics/ holds files' : 'the back end uses object storage'} and the environment declares no \`storage\` service ${WHY}`, { environment, reason: need.statics ? 'statics' : 'backend' }));
      if (storage !== undefined) {
        const problems = storageProblems(storage.service);
        if (problems.length > 0) findings.push(found('STACK_STORAGE_IMAGE_SHAPE', `${storage.dir}/compose.yaml`, `${at}: the \`storage\` service breaks the direct MinIO contract: ${problems.join('; ')} ${WHY}`, { environment }));
        if (media && init === undefined) findings.push(found('STACK_STORAGE_IMAGE_SHAPE', `${storage.dir}/compose.yaml`, `${at}: statics/ holds media and the compose declares no one-shot \`storage-init\` service ${WHY}`, { environment }));
      }
      if (init !== undefined) {
        const problems = initProblems(init.service, init.dir, hasFolder);
        if (problems.length > 0) findings.push(found('STACK_STORAGE_IMAGE_SHAPE', `${init.dir}/compose.yaml`, `${at}: \`storage-init\` breaks the provisioning shape: ${problems.join('; ')} ${WHY}`, { environment }));
      }
    } else if (plain(spec.deploy)) {
      const images = map(spec.deploy.images);
      if (images.storage !== undefined) findings.push(found('STACK_STORAGE_IMAGE_SHAPE', STACK_FILE, `${at}.deploy.images.storage must be omitted: storage runs the digest-pinned StarCi MinIO directly ${WHY}`, { environment }));
      if (spec.runtime === 'docker-swarm' && need.needed && Array.isArray(spec.composeFiles) && spec.composeFiles.length > 0) {
        const services = compose(environment, spec);
        const storage = services.find((entry) => entry.name === 'storage');
        if (storage === undefined) findings.push(found('STACK_STORAGE_MISSING', STACK_FILE, `${at}: the project needs its own object store and the Swarm stack declares no \`storage\` service ${WHY}`, { environment, reason: need.statics ? 'statics' : 'backend' }));
        else {
          const problems = storageProblems(storage.service);
          if (problems.length > 0) findings.push(found('STACK_STORAGE_IMAGE_SHAPE', `${storage.dir}/stack.yaml`, `${at}: the Swarm \`storage\` service breaks the direct MinIO contract: ${problems.join('; ')} ${WHY}`, { environment }));
        }
      }
    }
  }
  return findings;
}

/** Findings of `stack-storage-missing` at the app root of an app. */
export function stackStorageRuleFindings({ repoRoot, repo, isRoot, all = [] }: { repoRoot: string; repo: Repo; isRoot: boolean; all?: string[] }): Finding[] {
  if (repo?.kind !== 'app' || isRoot === false) return [];
  const { doc } = findStackDeclaration(repoRoot);
  if (!doc) return [];
  return stackStorageFindings({
    stack: doc, packageJson: readJson(repoRoot, 'package.json'),
    staticsFiles: all.map((file) => file.replaceAll('\\', '/')).filter((file) => file.startsWith(`${STATICS_DIR}/`)),
    compose: (environment, spec) => composeServices(repoRoot, environment, spec),
  });
}
