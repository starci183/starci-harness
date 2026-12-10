import type { Observed } from "./probe.js"
import type { Addon, AddonKind, HostConfig, Limits, Platform, PlatformKind } from "./schema.js"

/**
 * The provider interface of `starci host plan|apply|status`: one PlatformProvider per platform kind and one AddonProvider per addon kind, each
 * judging what it owns against one read of the host. A new kind is one more provider in `providers/index.ts`; plan, apply and status never
 * change. A provider is pure: it reads the observation and returns changes whose apply steps are scripts; only apply.ts runs a script.
 */

/** What a change does: nothing, adds, changes in place, moves a function from where it runs today, or needs a hand the CLI has not got. */
export type Action = "none" | "create" | "update" | "move" | "blocked"

/** A value apply obtains on this machine at run time and hands the step on its stdin, never in argv, a print or a file here. */
export interface StepInput {
    readonly env: string
    readonly from: { readonly kind: "gh-runner-token"; readonly repo: string }
}

/** One script of an apply: idempotent (it checks before it acts), run as root through `sudo -n` when `root`. */
export interface ApplyStep {
    readonly id: string
    readonly summary: string
    readonly root: boolean
    readonly script: string
    readonly inputs?: readonly StepInput[]
}

/** One line of the plan: the subject (`platform docker-build`, `addon registry`, `edge`), its action, the evidence, and the steps apply runs. */
export interface Change {
    readonly subject: string
    readonly action: Action
    readonly detail: readonly string[]
    readonly steps: readonly ApplyStep[]
    /** The memory (MiB) the change newly reserves on the host when applied: a new daemon's cap, a new VM, a new stack's limits. */
    readonly memoryMib?: number
}

/** The pinned images the providers render, resolved once from contexts/stack/pins.yaml (digests only). */
export interface Images {
    readonly socat: string
    readonly zot: string
    readonly runner: string
    readonly buildkit: string
    readonly htpasswd: string
    readonly alloy: string
    readonly nodeExporter: string
    readonly cadvisor: string
    /** The oauth2-proxy of each proxy client of a host's Keycloak layer (sso.ts). */
    readonly oauth2Proxy?: string
    /** Every pin a catalog entry names, resolved by pin name (`repository:version@sha256:...`). */
    readonly pins?: Readonly<Record<string, string>>
}

/** What every provider reads. */
export interface ProviderContext {
    readonly config: HostConfig
    readonly observed: Observed
    readonly images: Images
    /** The A records of the edge's host names as this machine resolves them (plan only); absent, DNS is not judged. */
    readonly dns?: Readonly<Record<string, readonly string[]>>
}

/** Health of one addon or platform: up (true, false, or null when it cannot be read), the evidence, and its use against its limits. */
export interface Health {
    readonly subject: string
    readonly up: boolean | null
    readonly detail: string
    readonly usage: { readonly cpuPercent: number; readonly memoryMib: number } | null
    readonly limits: Limits | null
    /** The parts of an addon made of components (a monitor), each judged on its own. */
    readonly parts?: readonly Health[]
}

export interface PlatformProvider<P extends Platform = Platform> {
    readonly kind: PlatformKind
    readonly plan: (name: string, platform: P, context: ProviderContext) => Change
    readonly status: (name: string, platform: P, context: ProviderContext) => Health
}

export interface AddonProvider {
    readonly kind: AddonKind
    readonly plan: (addon: Addon, context: ProviderContext) => Change
    readonly status: (addon: Addon, context: ProviderContext) => Health
}

/** A change with nothing to do. */
export const unchanged = (subject: string, ...detail: string[]): Change => ({ subject, action: "none", detail, steps: [] })
