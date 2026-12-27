// Build only the selected Compose services and their buildable dependencies. Never push a reference from an app's Compose file.
import fs from 'node:fs';
import path from 'node:path';
import { tempRoot } from '../runtime/engine/temp-root.mjs';
import { parseYaml } from '../runtime/engine/yaml.mjs';
import type { StackContext } from './context.mjs';
import { failure, refusal } from './errors.mjs';
import type { LocalConfig } from './local-config.mjs';
import { compose, localEngine } from './local-run.mjs';
import type { ActionResult } from './remote.mjs';

interface Service {
  build?: string | { tags?: unknown; outputs?: unknown; cache_to?: unknown };
  depends_on?: string[] | Record<string, unknown>;
  extends?: unknown;
}

type Images = Record<string, string>;

/** Read just the service graph, without asking Docker to resolve or print any environment values. */
export function devImages(local: LocalConfig, names?: readonly string[]): Images {
  const services = new Map<string, Service>();
  for (const file of local.composeFiles) {
    const doc = parseYaml(fs.readFileSync(file, 'utf8')) as { services?: Record<string, Service>; include?: unknown } | null;
    if (doc?.include !== undefined) throw refusal('STACK_LOCAL_COMPOSE', 'declare the dev Compose files explicitly in composeFiles');
    for (const [name, service] of Object.entries(doc?.services ?? {})) {
      if (service?.extends !== undefined) throw refusal('STACK_LOCAL_COMPOSE', 'declare the dev service build directly in composeFiles');
      const build = service?.build;
      if (build && typeof build === 'object' && (build.tags || build.outputs || build.cache_to)) throw refusal('STACK_LOCAL_COMPOSE', 'dev builds cannot export additional tags, outputs or cache destinations');
      services.set(name, { ...services.get(name), ...service });
    }
  }
  const selected = new Set(names ?? services.keys());
  const images: Images = {};
  for (const name of selected) {
    const service = services.get(name);
    const needs = service?.depends_on ?? [];
    for (const dep of Array.isArray(needs) ? needs : Object.keys(needs)) selected.add(dep);
    if (!service?.build) continue;
    if (!local.devRegistry) throw refusal('STACK_BUILD_REGISTRY', 'declare images.devRegistry.host as 127.0.0.1:<port> for dev image builds');
    const tag = local.env.replaceAll('/', '-');
    if (![local.appProject, name, tag].every((part) => /^[a-z0-9][a-z0-9._-]*$/u.test(part))) throw refusal('STACK_BUILD_REGISTRY', 'dev image names need a lowercase project, service and environment');
    images[name] = `${local.devRegistry}/${local.appProject}/${name}:${tag}`;
  }
  return images;
}

/** Keep the same local image names through build and startup. The temporary override contains only names and pull policy. */
export async function withDevImages(ctx: StackContext, local: LocalConfig, images: Images, values: Record<string, string>, start?: (configured: LocalConfig) => Promise<void>): Promise<void> {
  const names = Object.keys(images);
  if (!names.length) return start?.(local);
  const dir = fs.mkdtempSync(path.join(tempRoot(), 'dev-images-'));
  const file = path.join(dir, 'images.yaml');
  try {
    const services = Object.fromEntries(Object.entries(images).map(([name, image]) => [name, { image, pull_policy: 'never' }]));
    fs.writeFileSync(file, JSON.stringify({ services }));
    const configured = { ...local, composeFiles: [...local.composeFiles, file] };
    const built = await compose(ctx, configured, ['build', ...names], { values, heavy: true });
    if (built.status !== 0) throw failure('STACK_LOCAL_COMPOSE', `dev image build failed for ${names.join(', ')}`);
    for (const image of Object.values(images)) {
      const pushed = ctx.spawn('docker', ['push', image], { cwd: local.repoRoot, env: localEngine(ctx.env) });
      if (pushed.status !== 0) throw failure('STACK_LOCAL_COMPOSE', `dev image push failed for ${image}. Check the declared local registry.`);
    }
    await start?.(configured);
  } finally {
    fs.rmSync(file, { force: true });
    fs.rmdirSync(dir);
  }
}

/** The standalone dev build never starts the stack or opens its custody. */
export async function buildLocal(ctx: StackContext, local: LocalConfig, { execute = false } = {}): Promise<ActionResult> {
  const images = devImages(local);
  const lines = Object.values(images).map((image) => `local build and push: ${image}`);
  if (!lines.length) lines.push('no custom Compose images');
  if (execute) await withDevImages(ctx, local, images, {});
  else lines.push('dry run: nothing built or pushed');
  return { ok: true, lines, data: { images, execute } };
}
