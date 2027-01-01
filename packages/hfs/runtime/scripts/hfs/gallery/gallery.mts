// gallery.mts - the gallery of shapes an app may keep, never one it owes (`app-gallery-invalid`, contexts/app/brand.md): the parameters the rules, the sync
// templates and the dev stack read from `ruleParams.gallery` of the slot manifest, and the one place the gallery port is derived from the project
// base port (`environments.<env>/<stack>.local.basePort`, stack-base-port.mts): base + `portOffset`. Pure functions; nothing here touches the disk.
import { isPlainObject as plain } from '../../../engine/plain-object.mjs';
import { loadSlotManifest } from '../slot/slots.mjs';
import { GALLERY_ROUTE } from '../stack/stack-local-config.mjs';
import { declaredUnits, ENVIRONMENT_LEVELS, levelOf } from '../../lib/stack-units.mjs';

/** The `ruleParams.gallery` block of the slot manifest. */
export interface GalleryParams {
  /** The folder of the gallery site that draws the shapes (contexts/app/brand.md). */
  site: string;
  /** The package script that serves it. */
  devScript: string;
  /** The gallery port is the project base port plus this. */
  portOffset: number;
  /** The exact Vite version the managed package.json pins. */
  vite: string;
}

type Manifest = { ruleParams?: Record<string, unknown> };

/** The gallery parameters of the manifest (the bundled one by default). */
export function galleryParams(manifest: Manifest = loadSlotManifest() as Manifest): GalleryParams {
  const block = manifest.ruleParams?.['gallery'];
  if (!plain(block)) throw new Error('the slot manifest has no ruleParams.gallery');
  return block as unknown as GalleryParams;
}

/** The port the gallery of an app serves on, or null when the app declares no base port. */
export const galleryPort = (basePort: number | null | undefined, params: GalleryParams): number | null =>
  typeof basePort === 'number' && Number.isInteger(basePort) ? basePort + params.portOffset : null;

/** The `local.basePort` of a parsed stack declaration: the first docker-compose unit's that declares one, the dev units first (then staging, prod; declared order within a level); null when none. */
export function declaredBasePort(doc: unknown): number | null {
  const environments = plain(doc) && plain((doc as Record<string, unknown>)['environments']) ? (doc as { environments: Record<string, unknown> }).environments : {};
  const units = declaredUnits(doc);
  const order = ENVIRONMENT_LEVELS.flatMap((level) => units.filter((unit) => levelOf(unit) === level));
  for (const name of order) {
    const spec = environments[name];
    if (!plain(spec) || (spec as Record<string, unknown>)['runtime'] !== 'docker-compose') continue;
    const local = (spec as Record<string, unknown>)['local'];
    const base = plain(local) ? (local as Record<string, unknown>)['basePort'] : undefined;
    if (Number.isInteger(base)) return base as number;
  }
  return null;
}

/** The public hosts the dev tunnel declares for the gallery (`local.tunnel.routes[]` named `gallery`) in the environments `declaredBasePort` reads, sorted, without duplicates; empty when none. */
export function declaredGalleryHosts(doc: unknown): string[] {
  const environments = plain(doc) && plain((doc as Record<string, unknown>)['environments']) ? (doc as { environments: Record<string, unknown> }).environments : {};
  const hosts = new Set<string>();
  for (const unit of declaredUnits(doc)) {
    const spec = environments[unit];
    if (!plain(spec) || (spec as Record<string, unknown>)['runtime'] !== 'docker-compose') continue;
    const local = (spec as Record<string, unknown>)['local'];
    const tunnel = plain(local) ? (local as Record<string, unknown>)['tunnel'] : undefined;
    const routes = plain(tunnel) && Array.isArray((tunnel as Record<string, unknown>)['routes']) ? ((tunnel as Record<string, unknown>)['routes'] as unknown[]) : [];
    for (const route of routes) if (plain(route) && (route as Record<string, unknown>)['name'] === GALLERY_ROUTE && typeof (route as Record<string, unknown>)['host'] === 'string') hosts.add((route as Record<string, unknown>)['host'] as string);
  }
  return [...hosts].sort();
}

/** The tunnel hosts as the flags of `starci test gallery dev` in the managed package.json of the site; a host that is no plain host name is left out. */
export const galleryHostFlags = (hosts: readonly string[]): string => hosts.filter((host) => /^[A-Za-z0-9.-]+$/u.test(host)).map((host) => ` --allow-host ${host}`).join('');
