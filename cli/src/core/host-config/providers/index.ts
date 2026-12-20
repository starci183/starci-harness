import type { AddonProvider, PlatformProvider } from "../model.js"
import type { AddonKind, Platform, PlatformKind } from "../schema.js"
import { dockerPlatform, registryAddon, runnerAddon, stacksAddon } from "./docker.js"
import { catalogAddon } from "./catalog.js"
import { appsAddon, k3sPlatform } from "./k3s.js"
import { libvirtPlatform, machinesAddon } from "./libvirt.js"
import { monitorAddon, monitorAgentAddon } from "./monitor.js"

/**
 * The one registry of providers: a platform kind and an addon kind each map to exactly one provider. A new kind is a new provider here and a
 * new entry in schema.ts ADDON_PLATFORM; plan, apply and status read only these maps.
 */
export const PLATFORM_PROVIDERS: { readonly [K in PlatformKind]: PlatformProvider<Extract<Platform, { kind: K }>> } = {
    docker: dockerPlatform,
    k3s: k3sPlatform,
    libvirt: libvirtPlatform,
}

export const ADDON_PROVIDERS: Readonly<Record<AddonKind, AddonProvider>> = {
    stacks: stacksAddon,
    registry: registryAddon,
    runner: runnerAddon,
    apps: appsAddon,
    machines: machinesAddon,
    monitor: monitorAddon,
    "monitor-agent": monitorAgentAddon,
    catalog: catalogAddon,
}

/** The provider of one platform, typed by its kind. */
export const platformProvider = (platform: Platform): PlatformProvider => PLATFORM_PROVIDERS[platform.kind] as PlatformProvider
