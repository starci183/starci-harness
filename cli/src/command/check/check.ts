import { readFileSync } from "node:fs"
import { join } from "node:path"
import { recordPlan } from "../../shared/heavy/index.js"
import { Refusal } from "../../shared/errors.js"
import { captureGit, refExists, repositoryRoot } from "../../shared/git.js"
import { defineVerb, EVERYONE } from "../../shared/verb.js"
import { listPackages } from "../../shared/workspace.js"
import { assertPosixSh } from "../../shared/posix-sh.js"
import { affectedBy } from "../../shared/release/affected.js"
import { grammarProofNoticesIn } from "../../shared/release/grammar-proof.js"
import { isHarnessCheckout } from "../../shared/harness-checkout.js"
import { findingLines, runStep } from "../../shared/release/check-steps.js"
import { CI_WORKFLOW, ciLightGates, ESM_DIST, runHarnessGate } from "../../shared/release/harness-gate.js"
import type { HarnessGate } from "../../shared/release/harness-gate.js"

/** Where HEAD forks from origin/dev (the branch it lands on), else from origin/main: what the Grammar notices measure the lane's files from. */
const forkPoint = async (root: string): Promise<string | undefined> => {
    for (const trunk of ["origin/dev", "origin/main"]) {
        if (!(await refExists(root, trunk))) continue
        const fork = await captureGit(["merge-base", "HEAD", trunk], root)
        if (fork.exitCode === 0 && fork.stdout.trim() !== "") return fork.stdout.trim()
    }
    return undefined
}

/** The files the lane changed since it forked; none when no trunk is known. */
const changedSinceFork = async (root: string): Promise<string[]> => {
    const fork = await forkPoint(root)
    if (fork === undefined) return []
    const diff = await captureGit(["diff", "--name-only", "--no-renames", fork, "HEAD"], root)
    return diff.stdout.split("\n").filter((line) => line !== "")
}

/** Flags of the two-level check, kept only so that each is refused with what to run instead. */
const GONE = ["base", "level"] as const

/**
 * `starci check`: the harness's own check (contexts/work/lane.md), one level everywhere: the gate a lane lands with runs the same steps as CI.
 */
export const checkVerb = defineVerb({
    path: ["check"],
    summary: "the harness's own check, one level: CI's light gates, then every package and the CLI with lint and tests, then check esm-dist",
    effect: "local-write",
    roles: EVERYONE,
    schema: "starci/release-gate",
    flags: {
        base: { kind: "string", summary: "gone: starci check judges the whole tree" },
        level: { kind: "string", summary: "gone: starci check has one level" },
    },
    demands: (given) => {
        const gone = GONE.find((flag) => given[flag] !== undefined)
        return gone === undefined ? undefined : `--${gone} is gone: starci check has one level and judges the whole tree. Run \`starci check\`.`
    },
    run: async (context) => {
        assertPosixSh("check")
        const root = await repositoryRoot(context.cwd)
        if (!isHarnessCheckout(root)) throw new Refusal("RELEASE_GATE_NOT_HARNESS", `${root} is not the harness checkout (cli/, and hfs.json of kind runtime); an app checks with starci app check [--release]`)
        const plan = await affectedBy(root, "", undefined)
        const all = listPackages(root)
        const scriptsOf = (dir: string): Readonly<Record<string, string>> => all.find((pkg) => pkg.relativeDir === dir)?.scripts ?? {}
        const light = ciLightGates(readFileSync(join(root, CI_WORKFLOW), "utf8"))
        const gate = await runHarnessGate(root, plan, scriptsOf, light, runStep, context.progress, recordPlan, [ESM_DIST])
        const ran = gate.steps.filter((step) => step.ok !== "skipped").length
        // A Grammar component changed without its story or its contract and context (CONTRIBUTING.md#the-grammar): a notice for the review, never red.
        const notices = grammarProofNoticesIn(root, await changedSinceFork(root))
        const line = `gate ${gate.verdict}: ${String(ran)} step(s) ran, ${String(gate.steps.length - ran)} skipped behind a red build or light gate`
        const lines = [...gate.summary, line, ...gate.findings.flatMap((finding) => findingLines(finding)), ...notices.map((notice) => `notice ${notice}`)]
        const data: HarnessGate & { readonly notices: readonly string[]; readonly line: string } = { ...gate, notices, line }
        return { data, message: lines.join("\n"), exitCode: gate.verdict === "green" ? 0 : 1 }
    },
})
