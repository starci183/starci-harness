import { describeOutcomes, hostUninstall, loadHost, selectServices, targetPlatform } from "../../shared/services/host.js"
import { defineVerb } from "../../shared/verb.js"

/** `starci host uninstall [ids]`: removes the schedules `host install` registered; a task no service declares is never touched. */
export const hostUninstallVerb = defineVerb({
    path: ["host", "uninstall"],
    summary: "remove the schedules and launchers of the host services; StarCi tasks infra/host/services.yaml does not declare are never touched",
    effect: "host",
    roles: ["owner"],
    schema: "starci/host-uninstall",
    flags: {
        ids: { kind: "rest", summary: "the services to uninstall (default every service with a schedule)" },
        execute: { kind: "boolean", summary: "remove the schedules (default: a dry run that prints the exact scheduler argv)" },
        platform: { kind: "string", summary: "plan for another platform (win32, linux, darwin); only as a dry run (without --execute)" },
    },
    run: async (context, flags) => {
        const platform = targetPlatform(flags.platform, !flags.execute)
        const outcomes = await hostUninstall(selectServices(loadHost(), flags.ids), context.cwd, !flags.execute, platform)
        return { data: { dry: !flags.execute, platform, outcomes }, message: describeOutcomes(outcomes) }
    },
})
