import { runPlan, runSteps, sessionFor } from "../../shared/infra/fleet.js"
import type { StepOutcome } from "../../shared/infra/fleet.js"
import { publicKeyOf } from "../../shared/infra/local.js"
import { bootstrapPlan } from "../../shared/infra/plan.js"
import { ownerStore, requireKey, SERVER_KEYS } from "../../shared/infra/sealed.js"
import { headline } from "../../shared/exec.js"
import { defineVerb } from "../../shared/verb.js"
import type { VerbResult } from "../../shared/verb.js"
import { EXECUTE, OWNER, pinsOf, planResult, scopeOf, SERVER_ID } from "./shared.js"
import type { VpsData } from "./shared.js"

/**
 * `starci vps bootstrap <id> [--execute]`: brings a server to infra/vps/policy.yaml. After the ops user exists, the CLI logs in again as
 * that user with the sealed key and checks `sudo -n`; only then sshd turns password login off and the sealed login becomes the
 * ops user. Every step is idempotent: a second run changes nothing. What else the box runs (a panel, a web server, a firewall) is
 * observed and worked around by each step, never refused.
 */
export const vpsBootstrapVerb = defineVerb({
    path: ["vps", "bootstrap"],
    summary: "bring a managed server to infra/vps/policy.yaml beside whatever else it runs: ops user (key only, sudo), sshd hardening (a panel's password logins kept), firewall with 80/443/ssh open (an active CSF, firewalld or ufw adopted, never replaced), fail2ban or CSF lfd, automatic security updates, Docker at its pin (an existing engine adopted); a dry run until --execute, idempotent",
    effect: "remote",
    roles: OWNER,
    schema: "starci/vps-bootstrap",
    flags: { id: SERVER_ID, execute: EXECUTE },
    run: async (context, flags): Promise<VerbResult<VpsData>> => {
        const scope = scopeOf(flags.id)
        const plan = bootstrapPlan(scope.policy, scope.server, pinsOf(scope))
        if (!flags.execute) return planResult(plan, undefined)
        const store = await ownerStore()
        const sealed = store.open(scope.server.sealedFile)
        const secrets = { OPS_PUBLIC_KEY: await publicKeyOf(requireKey(sealed, SERVER_KEYS.privateKey, scope.server.sealedFile)) }
        const split = plan.steps.findIndex((step) => step.id === "ops-user") + 1
        const first = await runPlan(scope.policy, scope.server, store, { ...plan, steps: plan.steps.slice(0, split) }, secrets, context.progress)
        if (first.some((outcome) => outcome.outcome === "failed")) return planResult(plan, first)
        // The ops user must log in with the sealed key and use sudo before password login is turned off.
        const opsUser = scope.policy.bootstrap.opsUser
        const check = await sessionFor(scope.policy, scope.server, store, opsUser)
        let rest: StepOutcome[]
        try {
            const probe = await check.run({ script: "sudo -n true && echo unchanged", root: false, timeoutMs: scope.policy.ssh.connectTimeoutSeconds * 3000 })
            if (probe.exitCode !== 0) return planResult(plan, [...first, { id: "ops-login", outcome: "failed", detail: `${opsUser} cannot log in with the sealed key or use sudo: ${headline(probe.stderr) || `exit ${String(probe.exitCode)}`}` }])
            context.progress(`ops-login: ${opsUser} logs in with the sealed key and uses sudo`)
            rest = await runSteps(scope.policy, check, plan.steps.slice(split), secrets, context.progress)
        } finally {
            check.close()
        }
        const outcomes = [...first, { id: "ops-login", outcome: "unchanged" as const, detail: "" }, ...rest]
        if (!rest.some((outcome) => outcome.outcome === "failed") && sealed[SERVER_KEYS.user] !== opsUser) {
            store.write(scope.server.sealedFile, { [SERVER_KEYS.user]: opsUser })
            return planResult(plan, outcomes, [`  the sealed login of ${scope.server.id} is now ${opsUser}`])
        }
        return planResult(plan, outcomes)
    },
})
