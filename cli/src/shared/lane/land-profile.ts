import { join } from "node:path"
import { Refusal } from "../errors.js"
import { isHarnessCheckout } from "../harness-checkout.js"

/**
 * What `lane gate` runs depends on the repository it lands on. An app (the default) is judged with its own pinned CLI (`app check --env prod`,
 * or `app push origin HEAD:<branch>`, which runs it and commits its records). The harness repository itself has no root install and no app hook: its
 * gate is the harness's own check (`starci check`, the whole tree, records reused) run by the lane's own CLI, and its push is a plain `git push origin HEAD:<branch>`.
 */
export type LandProfileName = "app" | "harness"

/** One command a profile runs: the program and its arguments, in the lane's worktree. */
export interface ProfileCommand {
    readonly file: string
    readonly args: readonly string[]
}

/** How the harness profile gates and pushes a tree. */
export interface LandProfile {
    readonly name: LandProfileName
    /** The gate of the tree at `wt`. */
    readonly gate: (wt: string) => ProfileCommand
    /** The push of the judged tree at `wt` to `ref`. */
    readonly push: (wt: string, ref: string) => ProfileCommand
    /** How the gate is named in progress lines. */
    readonly gateLabel: string
}

/** The folder of an app's database migrations (the one its stack's migrate step applies and receipts): a landed lane is told the files it added there, and `lane pull` migrates when it moved. */
export const MIGRATIONS_FOLDER = "db/migrations/"

/** The app's own pinned CLI: an app is judged with the harness it pins. */
export const appCli = (wt: string): string => join(wt, "node_modules", "starci-harness", "dist", "main.js")

/** The harness gate's arguments. */
export const harnessGateArgs = (): string[] => ["check", "--json"]

/** The profile of the harness repository: `cliMain` (the lane's own running CLI) runs the harness gate in the tree, and a plain `git push` lands it. */
export const harnessProfile = (cliMain: string): LandProfile => ({
    name: "harness",
    gate: () => ({ file: process.execPath, args: [cliMain, ...harnessGateArgs()] }),
    push: (_wt, ref) => ({ file: "git", args: ["push", "origin", `HEAD:${ref}`] }),
    gateLabel: "check (the harness gate)",
})

/**
 * The profile a repository lands with: the one `flag` names (`--profile app|harness`), else the harness when `root` is the harness checkout (the
 * marker `release promote` and `starci npm publish-local` read: cli/ and an hfs.json of kind runtime), else an app.
 */
export const profileNameFor = (root: string, flag: string | undefined, isHarness: (root: string) => boolean = isHarnessCheckout): LandProfileName => {
    if (flag === "app" || flag === "harness") return flag
    if (flag !== undefined && flag !== "") throw new Refusal("CLI_USAGE", `--profile is app or harness, not "${flag}"`)
    return isHarness(root) ? "harness" : "app"
}

/** The lock-file scope of a profile in a shared lanes folder: an app keeps the plain names, the harness its own. */
export const lockScope = (profile: LandProfileName): string => (profile === "harness" ? "harness" : "")
