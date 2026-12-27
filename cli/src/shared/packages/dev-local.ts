import { captureGitSync, git } from "../git.js"
import { landIntoForRepo } from "../config/machines.js"
import { LOOPBACK, PORT } from "./local-registry.js"
import { existsSync, readFileSync } from "node:fs"
import { join, posix } from "node:path"
import { toolCacheDir } from "@starci/hfs/tool-cache"
import { z } from "zod"
import { Refusal } from "../errors.js"

/**
 * DEV-ONLY LOCAL-REGISTRY PINS.
 * An app may declare in its hfs.json `"deps": { "devAllowsLocalRegistry": true }`: its dev branch (and a lane branch, which lands on dev)
 * may then carry exact local-registry pins of the harness packages and the lockfile entries their install writes, so dev runs the
 * unreleased output at once. The push gate accepts DEPS_PIN_UNPUBLISHED for a version the local registry serves,
 * DEPS_LOCAL_REGISTRY_COMMITTED for references to that registry only, and DEPS_LOCK_INTEGRITY, and prints one note naming them.
 * Only a push whose every target ref is dev, a lane branch or the integration branch the lanes land into (landInto of the local settings) qualifies: `release promote`, `app release`, a prod deploy and a
 * push of main, a release branch or a tag pass no such target and keep refusing (a prod cut holds npm versions). No environment bypass.
 */
export const DEPS_KEY = "deps"
export const DEV_LOCAL_KEY = "devAllowsLocalRegistry"

/** The codes a declared dev push accepts. */
export const DEV_LOCAL_CODES = Object.freeze(["DEPS_PIN_UNPUBLISHED", "DEPS_LOCAL_REGISTRY_COMMITTED", "DEPS_LOCK_INTEGRITY"] as const)
export type DevLocalCode = (typeof DEV_LOCAL_CODES)[number]

/** Where a push goes: the remote refs it updates (git's pre-push stdin, third field). */
export interface PushTarget {
    readonly refs: readonly string[]
    /** The local objects git sends (a commit, or an annotated tag): what the push gate judges. Absent for a target that names none, judged on HEAD. */
    readonly commits?: readonly string[]
}

const DEV_REF = "refs/heads/dev"
const LANE_REF = /^refs\/heads\/lane\/[^\s]+$/

/** The remote refs of git's pre-push stdin (`<local ref> <local sha> <remote ref> <remote sha>` per line); malformed lines are skipped. */
export const prePushTarget = (text: string): PushTarget => {
    const lines = text
        .split(/\r?\n/)
        .map((line) => line.trim().split(/\s+/))
        .filter((parts) => parts.length === 4)
    const refs = lines.map((parts) => parts[2] ?? "")
    // A deletion sends no object (all zeros).
    const commits = lines.map((parts) => parts[1] ?? "").filter((sha) => !/^0+$/.test(sha))
    return commits.length === 0 ? { refs } : { refs, commits }
}

/**
 * True when the push lands on dev: at least one ref, and every ref is dev, a lane branch (which lands on dev) or one of `integration`, the repository's
 * integration branch a lane lands into instead (`refs/heads/dev2`, `integrationRefs`), whose content reaches dev by `starci lane promote`. Main, a release
 * branch or a tag in the same push disqualify it.
 */
export const landsOnDev = (target: PushTarget | undefined, integration: readonly string[] = []): boolean =>
    target !== undefined && target.refs.length > 0 && target.refs.every((ref) => ref === DEV_REF || LANE_REF.test(ref) || integration.includes(ref))

/** The integration branch the lanes of the repository at `root` land into, as a ref (`landInto` of the local settings), or none when they land on dev. Never throws. */
export const integrationRefs = (root: string): readonly string[] => {
    const listed = captureGitSync(["worktree", "list", "--porcelain"], root)
    const main = listed.exitCode === 0 ? listed.stdout.split(/\r?\n/).find((line) => line.startsWith("worktree "))?.slice("worktree ".length).trim() : undefined
    const into = landIntoForRepo(main ?? root)
    return into === "dev" ? [] : [`refs/heads/${into}`]
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)

/** Whether the hfs.json committed at `revision` declares `deps.devAllowsLocalRegistry: true` (a working-tree edit never counts). */
export const declaresDevLocal = async (root: string, revision: string): Promise<boolean> => {
    let text: string
    try {
        text = await git(root, ["show", `${revision}:hfs.json`])
    } catch {
        return false
    }
    let parsed: unknown
    try {
        parsed = JSON.parse(text)
    } catch {
        return false
    }
    if (!isRecord(parsed)) return false
    const deps = parsed[DEPS_KEY]
    return isRecord(deps) && deps[DEV_LOCAL_KEY] === true
}

/** The address of the local registry (`http://127.0.0.1:4873`): the only machine registry a dev push may name. */
export const LOCAL_REGISTRY_ADDRESS = `http://${LOOPBACK}:${String(PORT)}`

/** Whether a committed URL names exactly the local registry. */
export const namesLocalRegistry = (url: string): boolean => {
    try {
        const parsed = new URL(url.replace(/^\/\//, "http://"))
        return `${parsed.protocol}//${parsed.host}` === LOCAL_REGISTRY_ADDRESS
    } catch {
        return false
    }
}

/** An exact version (`0.55.0-content.4`), the only pin a dev push may hold from the local registry. */
export const EXACT_VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/

/** The one note line of a dev push that accepted codes. */
export const devLocalNote = (refs: readonly string[], accepted: readonly DevLocalCode[]): string =>
    `dev-local: ${refs.join(", ")} of an app declaring hfs.json deps.${DEV_LOCAL_KEY} accepts ${accepted.join(", ")} (local registry ${LOCAL_REGISTRY_ADDRESS}); release promote, app release, a prod deploy and a push of main refuse them`

/** The file an app's install of local packages is recorded in: the untracked tool cache of this checkout (slot `app.tool-cache`, beside the check journal), since the pins it changed are this checkout's files and an app holds no `.starciwork` there. */
export const installRecordFile = (root: string): string => join(toolCacheDir(root), "install-local.json")

const recordSchema = z.object({
    schema: z.literal("starci/deps-install-local"),
    registry: z.string(),
    packages: z.array(
        z.object({
            name: z.string(),
            version: z.string(),
            /** Each requirement the install replaced: its manifest, field and original spec (null: the entry did not exist and the install added it). */
            pins: z.array(z.object({ file: z.string(), field: z.string(), spec: z.string().nullable() })),
        }),
    ),
})

/** What `starci npm install-local` recorded: each package at its local version and the requirements it replaced. */
export type InstallRecord = z.infer<typeof recordSchema>

/** The checkout's install record, or undefined when nothing is installed locally. */
export const readInstallRecord = (root: string): InstallRecord | undefined => {
    const file = installRecordFile(root)
    if (!existsSync(file)) return undefined
    let raw: unknown
    try {
        raw = JSON.parse(readFileSync(file, "utf8"))
    } catch {
        raw = undefined
    }
    const parsed = recordSchema.safeParse(raw)
    if (!parsed.success) throw new Refusal("INSTALL_LOCAL_RECORD_UNREADABLE", `${file} is not a starci/deps-install-local record; delete it, read git diff of the package.json files and put back by hand only the pins that name a local version; any other edit there stays (contexts/lane/worktree/move-edit.yaml)`)
    return parsed.data
}

export const LOCKFILE_NAME = "package-lock.json"

/**
 * The install unit a manifest belongs to: the nearest folder at or above it (a repository path, "" for the root) that holds a
 * package-lock.json. The root and its workspaces share the root's lockfile; a package in a subfolder with a lockfile of its own (a
 * separate npm package, not a workspace) is installed alone in its folder, with its own lockfile.
 */
export const installUnitOf = (root: string, file: string): string => {
    let folder = posix.dirname(file)
    for (;;) {
        const here = folder === "." ? "" : folder
        if (here === "" || existsSync(join(root, here, LOCKFILE_NAME))) return here
        folder = posix.dirname(here)
    }
}
