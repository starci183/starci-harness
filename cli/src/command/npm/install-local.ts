import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { Refusal, UsageError } from "../../shared/errors.js"
import { gitOutcome, repositoryRoot } from "../../shared/git.js"
import { inOrder } from "../../shared/sequential.js"
import { defineVerb, EVERYONE } from "../../shared/verb.js"
import { integrityMismatches } from "../../shared/packages/lock-integrity.js"
import { localReferences, NPMJS_FLAGS, NPMJS_REGISTRY } from "../../shared/local-refs.js"
import { lockedHere, withoutLocked } from "../../shared/packages/lockfile.js"
import { PORT } from "../../shared/packages/local-registry.js"
import { npmCopy } from "../../shared/packages/npm-copy.js"
import { appNpm, assertNpm, manifestFiles, workingPins } from "../../shared/packages/packages.js"
import { installRecordFile, installUnitOf, LOCKFILE_NAME, readInstallRecord } from "../../shared/packages/dev-local.js"
import type { InstallRecord } from "../../shared/packages/dev-local.js"
import { lockPath, unitsOf, revertedTexts, lockTexts, writeTexts, unitLabel, installLocal, parseRequested } from "../../shared/packages/local-install.js"
import type { InstallUnit, UnitNpm, InstallLocalData } from "../../shared/packages/local-install.js"

/** The lines of the given units' lockfiles that name a registry on this machine. */
const lockfileReferences = (root: string, folders: readonly string[]): string[] =>
    folders.flatMap((folder) => {
        const where = lockPath(folder)
        const file = join(root, where)
        return existsSync(file) ? localReferences(where, readFileSync(file, "utf8")).map((one) => `${where}:${String(one.line)}`) : []
    })

/** The units a restore reinstalls: the root, and the unit of every pin the record holds. */
const restoreUnits = (root: string, record: InstallRecord): InstallUnit[] => {
    const units = unitsOf(root, record.packages.flatMap((one) => one.pins.map((pin) => ({ file: pin.file, name: one.name }))))
    return units.some((unit) => unit.folder === "") ? units : [{ folder: "", names: [] }, ...units]
}

/**
 * Applies a restore: puts the recorded pins back, drops every lock entry resolved on this machine in each unit's lockfile and runs npm
 * install from npmjs in each unit's folder; a failed install puts every unit's manifests and lockfile back.
 */
export const applyRestore = async (root: string, record: InstallRecord, npm: UnitNpm): Promise<{ readonly units: readonly InstallUnit[]; readonly skipped: readonly string[] }> => {
    const units = restoreUnits(root, record)
    const reverted = revertedTexts(root, record)
    const originals = new Map([...reverted.texts.keys()].map((file) => [file, readFileSync(join(root, file), "utf8")]))
    const locks = lockTexts(root, units)
    writeTexts(root, reverted.texts)
    for (const [folder, text] of locks) writeFileSync(join(root, lockPath(folder)), withoutLocked(text, lockPath(folder), lockedHere).text)
    try {
        for (const unit of units) await npm(join(root, unit.folder), ["install", "--no-audit", "--no-fund", "--prefer-online", ...NPMJS_FLAGS], unitLabel("npm install of the npm-served pins", unit.folder))
    } catch (error: unknown) {
        writeTexts(root, originals)
        for (const [folder, text] of locks) writeFileSync(join(root, lockPath(folder)), text)
        throw error
    }
    return { units, skipped: reverted.skipped }
}

/**
 * What to do by hand where no record tells which pins an install changed: it stays in the cache of the checkout that installed, so another worktree has none. The pins
 * alone are edited: git would take every other uncommitted edit of the file with them, and gives a committed pin back as it is.
 */
const withoutRecord = async (root: string, folders: readonly string[], stale: readonly string[]): Promise<string> => {
    const head = `no install-local record here (it stays in the checkout that installed), but ${stale.slice(0, 3).join(", ")} names a registry on this machine`
    const committed = (await inOrder(folders, async (folder) => {
        const shown = await gitOutcome(root, ["show", `HEAD:${lockPath(folder)}`])
        return shown.ok ? localReferences(lockPath(folder), shown.out) : []
    })).flat()
    if (committed.length === 0) {
        return [
            `${head}, and HEAD does not. By hand, for the pins this install wrote and nothing else:`,
            "1. read git diff of the package.json files and set each pin that names a local version back to the one HEAD has; any other edit there stays (contexts/lane/worktree/move-edit.yaml)",
            `2. delete from the lockfile every "node_modules/..." entry whose "resolved" names this machine: ${stale.join(", ")}`,
            "3. run starci npm install in the lockfile's folder: npm resolves the entries that are gone",
        ].join("\n")
    }
    const local = (await workingPins(root)).filter((pin) => committed.some((one) => one.url.includes(`/${pin.name}/-/`)))
    const pins = local.map((pin) => `${pin.file} ${pin.field} ${pin.name} ${pin.spec}`)
    const named = pins.length === 0 ? "" : `: ${pins.join("; ")}`
    return [
        `${head}, and so does HEAD: git checkout gives the same lines back. By hand:`,
        `1. set each pin to a version npm serves (npm view <name> versions --registry=${NPMJS_REGISTRY})${named}`,
        `2. delete from the lockfile every "node_modules/..." entry whose "resolved" names this machine: ${stale.join(", ")}`,
        "3. run starci npm install <name>@<that version> for one of them in the lockfile's folder: npm resolves the entries that are gone; then commit the package.json and lockfile together",
    ].join("\n")
}

/** Puts the app back on npm-served versions: the recorded pins, then npm's own install of them in every unit they belong to. */
export const restoreLocal = async (root: string, npm: UnitNpm = appNpm): Promise<{ readonly data: InstallLocalData; readonly message: string }> => {
    const record = readInstallRecord(root)
    const lines: string[] = []
    const restored: string[] = []
    if (record === undefined) {
        const folders = [...new Set([LOCKFILE_NAME, ...(await manifestFiles(root))].map((file) => installUnitOf(root, file)))]
        const stale = lockfileReferences(root, folders)
        if (stale.length > 0) throw new Refusal("INSTALL_LOCAL_NO_RECORD", await withoutRecord(root, folders, stale))
        lines.push("nothing to restore: no package is installed from the local registry")
        return { data: { mode: "restore", registry: "", installed: [], restored, record: undefined }, message: lines.join("\n") }
    }
    const { units, skipped } = await applyRestore(root, record, npm)
    const folders = units.map((unit) => unit.folder)
    const left = lockfileReferences(root, folders)
    if (left.length > 0) throw new Refusal("INSTALL_LOCAL_RESTORE_INCOMPLETE", `${left.slice(0, 3).join(", ")} still names a registry on this machine after the pins were put back (${skipped.join("; ") || "no pin was skipped"}); fix those pins to npm versions and run the restore again`)
    for (const folder of folders) {
        const where = lockPath(folder)
        const foreign = await integrityMismatches(where, readFileSync(join(root, where), "utf8"), (name, version) => npmCopy(root, name, version))
        if (foreign.length > 0) throw new Refusal("INSTALL_LOCAL_RESTORE_INCOMPLETE", `${where} still holds builds that are not npm's: ${foreign.slice(0, 3).join("; ")}; fix those pins to versions npm serves and run the restore again`)
    }
    rmSync(installRecordFile(root), { force: true })
    restored.push(...record.packages.map((one) => one.name))
    lines.push(`restored ${restored.join(", ")} to the pins ${installRecordFile(root)} recorded, reinstalled from npm; ${folders.map(lockPath).join(", ")} hold npm's resolved and integrity again`, ...skipped.map((one) => `warning: ${one}`))
    return { data: { mode: "restore", registry: "", installed: [], restored, record: undefined }, message: lines.join("\n") }
}

/**
 * `starci npm install-local <package>[@version]...`: the app side of the local registry. For each named package it takes the version
 * `starci npm publish-local` published last (or the one named), sets every requirement of the package in the app's manifests to it (an
 * `overrides` entry for a package nothing requires), drops the package's lock entries so npm resolves it again, runs `npm install` with
 * `@starci` resolving from the registry on this machine (and, for `starci-harness`, the registry named for that command alone), every resolved
 * host kept (`--replace-registry-host=never`), and records the replaced pins in the untracked tool cache (`install-local.json` beside the check
 * journal). `--restore` puts those pins back, drops every lock entry resolved on this machine and installs from npmjs with the registry named on
 * the command, so the lockfile holds npm's `resolved` and integrity and no file naming the machine is committed (`DEPS_LOCAL_REGISTRY_COMMITTED`,
 * `DEPS_LOCK_INTEGRITY`). An install is dry until `--execute`; the restore acts at once.
 */
export const npmInstallLocalVerb = defineVerb({
    path: ["npm", "install-local"],
    summary: "install the version the local registry's last publish-local gave each named @starci package into the app like npm and record the pins they replace (dry until --execute); --restore puts the npm pins back and reinstalls from npmjs before a commit",
    effect: "local-write",
    roles: EVERYONE,
    schema: "starci/npm-install-local",
    flags: {
        packages: { kind: "rest", summary: "the packages (grammar or @starci/grammar; starci-harness for the CLI), each with an optional @<version> the registry lists; default the version published last" },
        execute: { kind: "boolean", summary: "apply a local install (without --execute a local install only prints the plan)" },
        restore: { kind: "boolean", summary: "immediately restore the recorded npm pins and reinstall from npmjs, even without --execute, dropping local registry entries" },
    },
    run: async (context, flags) => {
        const port = PORT
        if (flags.restore && flags.packages.length > 0) throw new UsageError("--restore takes no package: it puts back every pin the install recorded")
        if (!flags.restore && flags.packages.length === 0) throw new UsageError("name the packages to install (starci npm install-local grammar), or pass --restore")
        const root = await repositoryRoot(context.cwd)
        assertNpm(root)
        if (flags.restore) return restoreLocal(root)
        return installLocal(root, flags.packages.map(parseRequested), port, flags.execute)
    },
})
