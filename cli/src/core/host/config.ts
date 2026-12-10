import { existsSync } from "node:fs"
import { isAbsolute, resolve } from "node:path"
import { applyPlan, applySteps, describePlan, describeStatus, hostPlan, hostStatus } from "../../harness/host-config/host.js"
import { hostConfigPath, loadHostConfig } from "../../harness/host-config/schema.js"
import type { HostConfig } from "../../harness/host-config/schema.js"
import type { VerbResult } from "../../shared/verb.js"
import { defineVerb, EVERYONE } from "../../shared/verb.js"

/**
 * `starci host plan|apply <host>` and the host-file half of `starci host status <host>` (contexts/harness/host-config.md): a VPS declared
 * in an app repository's `.starcistacks/hosts/<host>.yaml`, platforms and addons, made to match its file.
 */

export const HOST_FILE_FLAGS = {
    dir: { kind: "string", summary: "the app checkout whose .starcistacks/hosts/<host>.yaml declares the machine (default: the current folder)" },
    file: { kind: "string", summary: "read this host file instead of <dir>/.starcistacks/hosts/<host>.yaml (an untracked copy, a fixture)" },
} as const

const resolvePath = (cwd: string, path: string): string => (isAbsolute(path) ? path : resolve(cwd, path))

/** The host file of a verb's flags. */
export const hostFileOf = (cwd: string, host: string, flags: { readonly dir: string | undefined; readonly file: string | undefined }): HostConfig =>
    loadHostConfig(resolvePath(cwd, flags.dir ?? "."), host, flags.file === undefined ? undefined : resolvePath(cwd, flags.file))

/** Whether `host status <name>` means a host file: one is named by --file, or <dir>/.starcistacks/hosts/<name>.yaml exists. */
export const isHostFile = (cwd: string, host: string, flags: { readonly dir: string | undefined; readonly file: string | undefined }): boolean =>
    flags.file !== undefined || existsSync(hostConfigPath(resolvePath(cwd, flags.dir ?? "."), host))

export const hostPlanVerb = defineVerb({
    path: ["host", "plan"],
    summary: "diff a host file (.starcistacks/hosts/<host>.yaml: platforms docker|k3s|libvirt, addons each on ONE platform) against the real machine over its ssh login, read-only: one line per platform, addon and the generated edge, = no change, + add, ~ change, > move, ! blocked (needs a hand the CLI has not got), with the steps apply would run; what the host runs that no addon declares is listed and never touched",
    effect: "read",
    roles: EVERYONE,
    schema: "starci/host-plan@1",
    flags: {
        host: { kind: "string", summary: "the host name: the file .starcistacks/hosts/<host>.yaml", required: true, positional: true },
        ...HOST_FILE_FLAGS,
        verbose: { kind: "boolean", summary: "print the evidence of unchanged lines too" },
    },
    run: async (context, flags): Promise<VerbResult<unknown>> => {
        const config = hostFileOf(context.cwd, flags.host, flags)
        const plan = await hostPlan(config, context.cwd)
        return { data: plan, message: describePlan(plan, flags.verbose) }
    },
})

export const hostApplyVerb = defineVerb({
    path: ["host", "apply"],
    summary: "print the plan of a host file and, only with --confirm, run its steps (platforms, then addons, then the edge), each idempotent: it adds and changes what the file declares and never removes or touches anything undeclared; a blocked line runs nothing; secrets (registry accounts) are generated on the host and never printed or stored here; the first failed step stops the rest",
    effect: "remote",
    roles: ["owner"],
    schema: "starci/host-apply@1",
    flags: {
        host: { kind: "string", summary: "the host name: the file .starcistacks/hosts/<host>.yaml", required: true, positional: true },
        ...HOST_FILE_FLAGS,
        confirm: { kind: "boolean", summary: "run the printed plan (default: print it and change nothing)" },
    },
    run: async (context, flags): Promise<VerbResult<unknown>> => {
        const config = hostFileOf(context.cwd, flags.host, flags)
        const plan = await hostPlan(config, context.cwd)
        const steps = applySteps(plan)
        const head = describePlan(plan)
        if (!flags.confirm) return { data: { plan, outcomes: [] }, message: `${head}\n${steps.length === 0 ? "nothing to apply" : `${String(steps.length)} step(s); run again with --confirm to apply them`}` }
        context.progress(head)
        const outcomes = await applyPlan(config, plan, context.cwd, true, context.progress)
        const red = outcomes.some((outcome) => outcome.outcome !== "done")
        const lines = outcomes.map((outcome) => `  ${outcome.outcome.padEnd(7)} ${outcome.id}: ${outcome.detail}`)
        return { data: { plan, outcomes }, message: [head, "apply:", ...(lines.length === 0 ? ["  nothing to apply"] : lines)].join("\n"), ...(red ? { exitCode: 1 } : {}) }
    },
})

/** The host-file half of `host status <host>`. */
export const hostFileStatus = async (cwd: string, host: string, flags: { readonly dir: string | undefined; readonly file: string | undefined }): Promise<VerbResult<unknown>> => {
    const status = await hostStatus(hostFileOf(cwd, host, flags), cwd)
    return { data: status, message: describeStatus(status), ...(status.red ? { exitCode: 1 } : {}) }
}

