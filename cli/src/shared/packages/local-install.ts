import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, join, posix } from "node:path"
import { isDeepStrictEqual } from "node:util"
import { Refusal } from "../errors.js"
import { captureGitSync } from "../git.js"
import { lockedHere, lockedPackages, withoutLocked } from "./lockfile.js"
import { installFlags, latestLocal, registryAnswers, registryUrl, registryVersions } from "./local-registry.js"
import { appNpm, packageName, parseManifest, readManifest, workingPins } from "./packages.js"
import { installRecordFile, installUnitOf, LOCKFILE_NAME, readInstallRecord } from "./dev-local.js"
import type { InstallRecord } from "./dev-local.js"
import { workspaceTest } from "./workspace-pins.js"

/** One package asked for: its name and, when given, the exact version of the registry. */
export interface Requested {
    readonly name: string
    readonly version: string | undefined
}

/** A package argument (`grammar`, `@starci/grammar`, either `@<version>`) as a name and an optional version. */
export const parseRequested = (argument: string): Requested => {
    const at = argument.lastIndexOf("@")
    if (at <= 0) return { name: packageName(argument), version: undefined }
    const version = argument.slice(at + 1)
    return { name: packageName(argument.slice(0, at)), version: version === "" ? undefined : version }
}

/** The version to install for each requested package: the one named (the registry must list it), or the one `starci npm publish-local` published last; refuses INSTALL_LOCAL_NONE when the registry holds none. */
const versionsFor = async (root: string, requested: readonly Requested[], port: number): Promise<{ readonly name: string; readonly version: string }[]> => {
    const resolved: { name: string; version: string }[] = []
    for (const one of requested) {
        if (one.version !== undefined) {
            if (!(await registryVersions(one.name, port, root)).includes(one.version)) throw new Refusal("INSTALL_LOCAL_NONE", `${registryUrl(port)} holds no ${one.name}@${one.version}; starci npm publish-local --execute --package ${one.name} publishes one`)
            resolved.push({ name: one.name, version: one.version })
            continue
        }
        const latest = await latestLocal(one.name, port, root)
        if (latest === undefined) throw new Refusal("INSTALL_LOCAL_NONE", `${registryUrl(port)} holds no local publish of ${one.name}; run starci npm publish-local --execute --package ${one.name} in the harness checkout first`)
        resolved.push({ name: one.name, version: latest })
    }
    return resolved
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)

/** A manifest's text with one requirement set (spec) or removed (null), in the file's own indent and line ending; an emptied `overrides` goes with it. */
export const withPin = (text: string, field: string, name: string, spec: string | null): string => {
    const bare = text.codePointAt(0) === 0xfeff ? text.slice(1) : text
    const parsed: unknown = JSON.parse(bare)
    if (!isRecord(parsed)) throw new Refusal("DEPS_MANIFEST_UNREADABLE", "a package.json holds a JSON object")
    const manifest = { ...parsed }
    const current = manifest[field]
    const table: Record<string, unknown> = isRecord(current) ? { ...current } : {}
    if (spec === null) Reflect.deleteProperty(table, name)
    else table[name] = spec
    if (spec === null && Object.keys(table).length === 0) Reflect.deleteProperty(manifest, field)
    else manifest[field] = table
    const indent = /^([ \t]+)"/m.exec(bare)?.[1] ?? "  "
    const eol = bare.includes("\r\n") ? "\r\n" : "\n"
    const written = JSON.stringify(manifest, null, indent).replaceAll("\n", eol)
    return `${written}${/\r?\n$/.test(bare) ? eol : ""}`
}

/** Writes the checkout's install record into the tool cache. */
export const writeInstallRecord = (root: string, record: InstallRecord): void => {
    const file = installRecordFile(root)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, `${JSON.stringify(record, null, 2)}\n`)
}

/** The lockfile of an install unit: its folder's package-lock.json, as a repository path. */
export const lockPath = (folder: string): string => (folder === "" ? LOCKFILE_NAME : posix.join(folder, LOCKFILE_NAME))

/** One install unit an install or a restore runs npm in: its folder and the packages whose pins it owns. */
export interface InstallUnit {
    readonly folder: string
    readonly names: readonly string[]
}

/** The units of a set of pin sites, each with the names it pins, the root first. */
export const unitsOf = (root: string, sites: readonly { readonly file: string; readonly name: string }[]): InstallUnit[] => {
    const byFolder = new Map<string, Set<string>>()
    for (const site of sites) {
        const folder = installUnitOf(root, site.file)
        byFolder.set(folder, (byFolder.get(folder) ?? new Set()).add(site.name))
    }
    return [...byFolder].map(([folder, names]) => ({ folder, names: [...names].toSorted((left, right) => left.localeCompare(right)) })).toSorted((left, right) => left.folder.localeCompare(right.folder))
}

/** The edits of one install: each manifest's new text, the requirements it replaced, and the units npm installs in. */
export interface InstallPlan {
    readonly texts: ReadonlyMap<string, string>
    readonly originals: ReadonlyMap<string, string>
    readonly packages: InstallRecord["packages"]
    readonly units: readonly InstallUnit[]
    /** Packages absent from both dependency lists and the root lockfile. An override alone installs nothing. */
    readonly absent: readonly string[]
    /** The pins written into a manifest no lockfile carries, as `<package> in <file>`: no install of the app reads them. */
    readonly unlocked: readonly string[]
}

/** True when an install in the manifest's unit reads it: it is the unit's own manifest or a workspace of it. A package beside the workspaces with no lockfile of its own is neither. */
const carriedByLockfile = (root: string, file: string): boolean => {
    const unit = installUnitOf(root, file)
    const folder = posix.relative(unit, posix.dirname(file))
    return folder === "" || (existsSync(join(root, unit, "package.json")) && workspaceTest(readManifest(join(root, unit, "package.json")))(folder))
}

/**
 * Plans the pins of an install: every requirement of a named package in the repository's manifests is raised to its local version in the
 * manifest that holds it, and a package nothing requires but the root lockfile holds (hfs, brought in by starci-harness) gets an `overrides`
 * entry in the root manifest. An override can change the version of a dependency but cannot add one to the tree.
 * The plan leaves out packages absent from both dependency lists and the lockfile and reports them in `absent`.
 * A pin in a manifest no lockfile carries is written and reported in `unlocked`: no unit installs it, so none is asked to resolve it.
 * Each edited manifest belongs to the install unit that owns it (`installUnitOf`). A package an earlier install already replaced keeps the
 * original specs that install recorded.
 */
export const planInstall = async (root: string, versions: readonly { readonly name: string; readonly version: string }[], before: InstallRecord | undefined): Promise<InstallPlan> => {
    const pins = await workingPins(root)
    const rootLock = join(root, "package-lock.json")
    const locked = new Set(existsSync(rootLock) ? lockedPackages(readFileSync(rootLock, "utf8"), "package-lock.json").map((one) => one.name) : [])
    const absent = versions.filter(({ name }) => !pins.some((pin) => pin.name === name && pin.field !== "overrides") && !locked.has(name)).map(({ name }) => name)
    const texts = new Map<string, string>()
    const originals = new Map<string, string>()
    const sites: { file: string; name: string }[] = []
    const unlocked: string[] = []
    const textOf = (file: string): string => texts.get(file) ?? readFileSync(join(root, file), "utf8")
    const edit = (file: string, field: string, name: string, spec: string): void => {
        if (!originals.has(file)) originals.set(file, readFileSync(join(root, file), "utf8"))
        texts.set(file, withPin(textOf(file), field, name, spec))
        if (carriedByLockfile(root, file)) sites.push({ file, name })
        else unlocked.push(`${name} in ${file}`)
    }
    const packages = versions.filter(({ name }) => !absent.includes(name)).map(({ name, version }) => {
        const own = pins.filter((pin) => pin.name === name)
        const targets = own.length > 0 ? own.map((pin) => ({ file: pin.file, field: pin.field })) : [{ file: "package.json", field: "overrides" }]
        for (const site of targets) edit(site.file, site.field, name, version)
        const recorded = before?.packages.find((entry) => entry.name === name)?.pins
        const replaced = recorded ?? (own.length > 0 ? own.map((pin) => ({ file: pin.file, field: pin.field, spec: pin.spec })) : [{ file: "package.json", field: "overrides", spec: null }])
        return { name, version, pins: replaced }
    })
    return { texts, originals, packages, units: unitsOf(root, sites), absent, unlocked }
}

export const writeTexts = (root: string, texts: ReadonlyMap<string, string>): void => {
    for (const [file, text] of texts) writeFileSync(join(root, file), text)
}

export interface InstallLocalData {
    readonly mode: "plan" | "install" | "restore"
    readonly registry: string
    readonly installed: readonly { readonly name: string; readonly version: string }[]
    readonly restored: readonly string[]
    readonly record: string | undefined
}

const RESTORE_STEP = "before a commit, put the npm pins back: starci npm install-local --restore"

/** Runs npm in one install unit's folder: the repository root or a subfolder package with its own lockfile. */
export type UnitNpm = (folder: string, args: readonly string[], label: string) => Promise<void>

export const unitLabel = (label: string, folder: string): string => (folder === "" ? label : `${label} in ${folder}/`)

/** Every unit's lockfile as it is now, by unit folder, to put back on a failure. */
export const lockTexts = (root: string, units: readonly InstallUnit[]): Map<string, string> => new Map(units.map((unit) => [unit.folder, readFileSync(join(root, lockPath(unit.folder)), "utf8")]))

/**
 * Applies an install plan: writes the pins, drops the named packages' lock entries in each unit's lockfile, runs npm install in each unit's
 * folder, and checks each unit's lockfile resolves its packages from the registry on this machine. Any failure puts every unit's manifests
 * and lockfile back as they were.
 */
export const applyInstall = async (root: string, plan: InstallPlan, port: number, npm: UnitNpm): Promise<void> => {
    const locks = lockTexts(root, plan.units)
    const rollBack = (): void => {
        writeTexts(root, plan.originals)
        for (const [folder, text] of locks) writeFileSync(join(root, lockPath(folder)), text)
    }
    writeTexts(root, plan.texts)
    for (const unit of plan.units) writeFileSync(join(root, lockPath(unit.folder)), withoutLocked(locks.get(unit.folder) ?? "", lockPath(unit.folder), (one) => unit.names.includes(one.name)).text)
    try {
        for (const unit of plan.units) await npm(join(root, unit.folder), ["install", "--no-audit", "--no-fund", "--prefer-online", ...installFlags(port, unit.names)], unitLabel("npm install of local packages", unit.folder))
    } catch (error: unknown) {
        rollBack()
        throw error
    }
    const npmServed = plan.units.flatMap((unit) => {
        const where = lockPath(unit.folder)
        const locked = lockedPackages(readFileSync(join(root, where), "utf8"), where)
        return unit.names.filter((name) => !locked.some((one) => one.name === name && lockedHere(one))).map((name) => `${name} (${where})`)
    })
    if (npmServed.length > 0) {
        rollBack()
        throw new Refusal("INSTALL_LOCAL_NOT_RESOLVED", `${npmServed.join(", ")} still resolve from npm after the install, not from ${registryUrl(port)}; the pins and the lockfiles are put back, run npm ci before anything else`)
    }
}

/** Installs the local versions into the app like npm and records the pins they replaced. */
export const installLocal = async (root: string, requested: readonly Requested[], port: number, execute: boolean, npm: UnitNpm = appNpm): Promise<{ readonly data: InstallLocalData; readonly message: string }> => {
    if (!(await registryAnswers(port))) throw new Refusal("LOCAL_REGISTRY_NOT_READY", `${registryUrl(port)} does not answer; start the local-registry service (starci host up local-registry) and publish with starci npm publish-local --execute`)
    const versions = await versionsFor(root, requested, port)
    const before = readInstallRecord(root)
    const plan = await planInstall(root, versions, before)
    const lines = versions.filter((one) => !plan.absent.includes(one.name)).map((one) => `${one.name}@${one.version}`)
    const absentLine = plan.absent.length === 0 ? [] : [`left out ${plan.absent.join(", ")}: no matching dependency or lockfile entry to install`]
    const unlockedLine = plan.unlocked.length === 0 ? [] : [`no lockfile carries ${plan.unlocked.join(", ")}: the pin alone is written, and an install in that folder takes it`]
    const lockfiles = plan.units.map((unit) => lockPath(unit.folder)).join(", ") || "no lockfile"
    if (!execute) {
        return { data: { mode: "plan", registry: registryUrl(port), installed: versions, restored: [], record: undefined }, message: [`would install ${lines.join(", ")} from ${registryUrl(port)} into ${lockfiles} (plan only, add --execute)`, ...absentLine, ...unlockedLine, ...plan.packages.flatMap((one) => one.pins.map((pin) => `  ${pin.file} ${pin.field} ${one.name}: ${pin.spec ?? "(none)"} -> ${one.version}`))].join("\n") }
    }
    await applyInstall(root, plan, port, npm)
    const kept = (before?.packages ?? []).filter((entry) => !plan.packages.some((one) => one.name === entry.name))
    writeInstallRecord(root, { schema: "starci/deps-install-local", registry: registryUrl(port), packages: [...kept, ...plan.packages].toSorted((left, right) => left.name.localeCompare(right.name)) })
    return {
        data: { mode: "install", registry: registryUrl(port), installed: versions, restored: [], record: installRecordFile(root) },
        message: [`installed ${lines.join(", ")} from ${registryUrl(port)}; the pins and ${lockfiles} name them, and ${installRecordFile(root)} records what they replaced`, ...absentLine, ...unlockedLine, RESTORE_STEP].join("\n"),
    }
}

/** The recorded pins that still hold their local version, put back to the spec they replaced; the manifests as text. */
export const revertedTexts = (root: string, record: InstallRecord): { readonly texts: Map<string, string>; readonly skipped: string[] } => {
    const texts = new Map<string, string>()
    const skipped: string[] = []
    for (const one of record.packages) {
        for (const pin of one.pins) {
            const text = texts.get(pin.file) ?? readFileSync(join(root, pin.file), "utf8")
            const table: unknown = readManifest(join(root, pin.file))[pin.field]
            const current = isRecord(table) ? table[one.name] : undefined
            if (current !== one.version) {
                skipped.push(`${pin.file} ${pin.field} ${one.name} is ${typeof current === "string" ? current : "gone"}, not ${one.version}: left as it is`)
                continue
            }
            texts.set(pin.file, withPin(text, pin.field, one.name, pin.spec))
        }
    }
    return { texts, skipped }
}

/**
 * The manifests of a record that hold more than its pins: with those put back they still differ from HEAD, so somebody edited them. Putting such a file back
 * with git would take that edit. A lockfile is npm's to write and is not judged.
 */
export const editedBeside = (root: string, record: InstallRecord): string[] =>
    [...new Set(record.packages.flatMap((one) => one.pins.map((pin) => pin.file)))].filter((file) => {
        if (!existsSync(join(root, file))) return true
        const shown = captureGitSync(["show", `HEAD:${file}`], root)
        const pins = record.packages.map((one) => ({ ...one, pins: one.pins.filter((pin) => pin.file === file) }))
        const text = revertedTexts(root, { ...record, packages: pins }).texts.get(file) ?? readFileSync(join(root, file), "utf8")
        return shown.exitCode !== 0 || !isDeepStrictEqual(parseManifest(text, file), parseManifest(shown.stdout, file))
    })
