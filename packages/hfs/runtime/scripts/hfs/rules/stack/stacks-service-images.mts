// stacks-service-images.mts - `stacks-code-bind-mount`: a customised service runs from an image the app builds, never from an upstream image with code mounted into it.
//   STACKS_CODE_BIND_MOUNT      a stack or compose file bind-mounts code, a script, a plugin or a writable repository path into a service container.
//                               Allowed: a named volume, a secret or config grant (not volumes), a bind under the data root (`${data}`, `${STACK_DATA_DIR}`) or a least grant (`${STACK_GRANT_<NAME>}`),
//                               the docker socket read-only, a read-only plain data file (json, yaml, toml, conf, ini, properties, txt, pem, crt, csv), and the app's read-only `statics/` media folder.
//   STACKS_IMAGE_BASE_UNPINNED  a Dockerfile of `.starcistacks/images/<name>/` has a FROM that is not digest-pinned.
//   STACKS_IMAGE_ENV_DIVERGES   a service that has an image folder runs a literal third-party image in some environment: every environment runs the
//                               image built from the folder (compose `build.context`, or a project-owned or variable image reference: a repository named
//                               <project> or <project>-<name>, as the managed images workflow publishes it), so dev and production share it.
import fs from 'node:fs';
import path from 'node:path';
import { isPlainObject as plain } from '../../../../engine/plain-object.mjs';
import { findStackDeclaration, readDeclaration, STACK_ROOT } from '../../../lib/stack-declaration.mjs';
import { imagesRegistryBlock, normalizeImagesRegistry } from '../../stack/stack-images-registry.mjs';
import { found, readJson } from '../read.mjs';
import type { Parsed, Repo } from '../rule-types.mjs';
import { UNIT_ID } from '../../../lib/stack-units.mjs';

/** An environments key judged here: a unit id `<env>/<stack>` (a key that is no unit id is refused by the shape rule). */
const ENV_NAME = UNIT_ID;
const DATA_ROOT = /^(?:\$\{(?:data|STACK_DATA_DIR|STACK_GRANT_[A-Z0-9_]+)\}|\$(?:data|STACK_DATA_DIR|STACK_GRANT_[A-Z0-9_]+))(?:[\\/]|$)/u;
const DATA_FILE = /\.(?:json|ya?ml|toml|conf|cnf|cfg|ini|properties|txt|pem|crt|csv)$/iu;
const SOCKET = '/var/run/docker.sock';
const mapping = (value: unknown): Parsed => (plain(value) ? (value as Parsed) : {});
type Finding = ReturnType<typeof found>;

/** One volume entry as { source, readOnly } when it is a bind mount (a host path), else null. */
function bindOf(entry: unknown): { source: string; readOnly: boolean } | null {
  if (typeof entry === 'string') {
    const parts = entry.split(':');
    const [source = '', , mode = ''] = parts;
    // one absolute path and nothing else is an anonymous volume: it names where the container keeps data, no host path
    if (parts.length === 1 && source.startsWith('/')) return null;
    if (!/^(?:\.|\/|~|\$\{|\$[A-Za-z])/u.test(source)) return null;
    return { source, readOnly: mode.split(',').includes('ro') };
  }
  const long = mapping(entry);
  if (long.type !== 'bind' || typeof long.source !== 'string') return null;
  return { source: long.source, readOnly: long.read_only === true };
}

/** Whether a bind mount is a data volume, plain read-only config data or the read-only `statics/` media folder, the line `stacks-code-bind-mount` draws. */
const allowedBind = ({ source, readOnly }: { source: string; readOnly: boolean }, dir: string): boolean => {
  if (DATA_ROOT.test(source)) return true;
  if (!readOnly) return false;
  if (source === SOCKET || DATA_FILE.test(source)) return true;
  return /^(?:\.|\/)/u.test(source) && path.posix.normalize(path.posix.join(dir, source.replaceAll('\\', '/'))).replace(/^\.$/u, '') === 'statics';
};

function bindFindings(display: string, environment: string, services: Parsed): Finding[] {
  const dir = path.posix.dirname(display);
  return Object.entries(services).flatMap(([name, service]) => (Array.isArray(mapping(service).volumes) ? (mapping(service).volumes as unknown[]) : [])
    .map(bindOf).filter((bind): bind is { source: string; readOnly: boolean } => bind !== null && !allowedBind(bind, dir))
    .map((bind) => found('STACKS_CODE_BIND_MOUNT', display, `${environment}: service ${name} bind-mounts ${bind.source}; code, plugins and scripts are baked into an image built from .starcistacks/images/${name}/ (FROM the pinned base, or the harness fork image), and only data volumes, secrets, read-only plain config data and the read-only statics/ media folder are mounted`)));
}

function dockerfileFindings(repoRoot: string): Finding[] {
  const images = path.join(repoRoot, STACK_ROOT, 'images');
  if (!fs.existsSync(images)) return [];
  return fs.readdirSync(images, { withFileTypes: true }).filter((entry) => entry.isDirectory()).flatMap((entry) => {
    const display = `${STACK_ROOT}/images/${entry.name}/Dockerfile`;
    let text: string;
    try { text = fs.readFileSync(path.join(images, entry.name, 'Dockerfile'), 'utf8'); } catch { return []; }
    const stages = new Set<string>();
    const findings: Finding[] = [];
    for (const line of text.split(/\r?\n/u)) {
      const from = /^\s*FROM\s+(?:--platform=\S+\s+)?(\S+)(?:\s+AS\s+(\S+))?/iu.exec(line);
      if (!from) continue;
      const ref = from[1] as string;
      if (from[2]) stages.add(from[2].toLowerCase());
      if (stages.has(ref.toLowerCase()) || ref === 'scratch') continue;
      if (!/@sha256:[0-9a-f]{64}/iu.test(ref)) findings.push(found('STACKS_IMAGE_BASE_UNPINNED', display, `FROM ${ref} is not pinned by digest (name@sha256:...)`));
    }
    return findings;
  });
}

/** The repository name of an image reference: its last path segment, without the tag or digest. */
const repositoryName = (image: string): string => (image.split('@')[0] ?? '').split('/').at(-1)?.split(':')[0] ?? '';

/**
 * Whether a service's image/build is the one built from its image folder, or a project-owned or variable reference: a project-owned
 * image is named `<project>` or `<project>-<name>` (as the managed images workflow publishes it, `ghcr.io/<owner>/<project>-<name>`) or
 * sits under a `<project>` namespace or under the `images.registry` namespace of the app (`<host>/<namespace>/<app>`), whatever its registry and digest (the deploy renders it with its placeholder digest).
 */
function builtFromFolder(service: Parsed, name: string, project: string, namespace: string | null): boolean {
  const build = service.build;
  const context = typeof build === 'string' ? build : typeof mapping(build).context === 'string' ? String(mapping(build).context) : '';
  if (context !== '' && context.replaceAll('\\', '/').includes(`images/${name}`)) return true;
  const image = typeof service.image === 'string' ? service.image : '';
  const repository = repositoryName(image);
  const ownNamespace = namespace !== null && (image.startsWith(`${namespace}/`) || image.includes(`/${namespace}/`));
  return image.includes('${') || image.startsWith(`${project}/`) || image.includes(`/${project}/`) || ownNamespace || repository === project || repository.startsWith(`${project}-`);
}

/** Findings of `stacks-code-bind-mount` for the app root. */
export function stacksServiceImageFindings({ repoRoot, repo, isRoot }: { repoRoot: string; repo: Repo; isRoot: boolean }): Finding[] {
  if (repo?.kind !== 'app' || isRoot === false) return [];
  const { doc } = findStackDeclaration(repoRoot);
  if (!doc) return [];
  const project = String(readJson(repoRoot, 'hfs.json')?.project ?? 'app');
  const namespace = normalizeImagesRegistry(imagesRegistryBlock(doc)).registry?.namespace ?? null;
  const folders = path.join(repoRoot, STACK_ROOT, 'images');
  const withFolder = new Set(fs.existsSync(folders) ? fs.readdirSync(folders, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name) : []);
  const findings = dockerfileFindings(repoRoot);
  for (const [environment, spec] of Object.entries(mapping(mapping(doc).environments))) {
    if (!ENV_NAME.test(environment) || !plain(spec)) continue;
    const files = Array.isArray((spec as Parsed).composeFiles) ? ((spec as Parsed).composeFiles as unknown[]) : [];
    for (const relative of files) {
      if (typeof relative !== 'string' || path.isAbsolute(relative) || relative.split(/[\\/]/u).includes('..')) continue;
      const file = path.join(repoRoot, STACK_ROOT, environment, relative);
      const display = path.relative(repoRoot, file).split(path.sep).join('/');
      const services = mapping(readDeclaration(file).doc?.services);
      findings.push(...bindFindings(display, environment, services));
      for (const [name, service] of Object.entries(services)) {
        if (withFolder.has(name) && !builtFromFolder(mapping(service), name, project, namespace)) findings.push(found('STACKS_IMAGE_ENV_DIVERGES', display, `${environment}: service ${name} has an image folder but runs ${String(mapping(service).image)}; every environment runs the image built from .starcistacks/images/${name}/ so dev and production share one image`));
      }
    }
  }
  return findings;
}
