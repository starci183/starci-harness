// A tracked package.json that is a template or a vendored copy is not a manifest the deps verbs read.
import assert from "node:assert/strict"
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { basename, dirname, join } from "node:path"
import test from "node:test"
import type { ToolRun } from "../exec.js"
import { captureGitSync } from "../git.js"
import { runOn } from "../heavy/index.js"
import type { DoorHost } from "../heavy/index.js"
import { doorOn, ownStore, steadyMachine } from "../heavy/virtual-host-fixture.js"
import { buildPackage, copiesStale, fileCopies, installPackage, installStale, isManifest, npmFailure, siblingsAhead, tail } from "./packages.js"

void test("the root and workspace package.json files are manifests", () => {
    assert.equal(isManifest("package.json"), true)
    assert.equal(isManifest("packages/grammar/package.json"), true)
})

void test("a vendored copy and a handlebars template are not manifests", () => {
    assert.equal(isManifest("node_modules/x/package.json"), false)
    assert.equal(isManifest("packages/eslint-canon-be/runtime/packages/hfs/templates/app/package-scripts/package.json"), false)
})

// A package build installs only a stale install; a worktree whose node_modules links a cached install is not stale while the packages match (DEPS_INSTALL_LINKED).
const lockOf = (packages: Record<string, { version: string }>): string => JSON.stringify({ lockfileVersion: 3, packages: { "": { name: "x" }, ...packages } })

void test("a linked node_modules whose install holds the lockfile's packages is not stale, however new the lockfile is", () => {
    const root = mkdtempSync(join(tmpdir(), "starci-stale-"))
    try {
        const shared = join(root, "shared", "node_modules")
        mkdirSync(shared, { recursive: true })
        const packages = { "node_modules/a": { version: "1.0.0" }, "node_modules/b": { version: "2.0.0" } }
        writeFileSync(join(shared, ".package-lock.json"), lockOf(packages))
        const folder = join(root, "checkout")
        mkdirSync(folder)
        symlinkSync(shared, join(folder, "node_modules"), "junction")
        writeFileSync(join(folder, "package-lock.json"), lockOf(packages))
        const later = new Date(Date.now() + 60_000)
        utimesSync(join(folder, "package-lock.json"), later, later)
        assert.equal(installStale(folder), false, "same packages, newer lockfile: nothing to install")
        writeFileSync(join(folder, "package-lock.json"), lockOf({ ...packages, "node_modules/b": { version: "2.1.0" } }))
        assert.equal(installStale(folder), true, "a locked version the install lacks is stale, and the refusal still guards the link")
        writeFileSync(join(folder, "package-lock.json"), lockOf({ ...packages, "node_modules/c": { version: "1.0.0" } }))
        assert.equal(installStale(folder), true, "a locked package the install lacks is stale")
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
})

void test("a folder with no install record is stale, and one with a record but no lockfile falls back to the record's age", () => {
    const root = mkdtempSync(join(tmpdir(), "starci-stale-"))
    try {
        assert.equal(installStale(root), true)
        mkdirSync(join(root, "node_modules"))
        writeFileSync(join(root, "node_modules", ".package-lock.json"), lockOf({}))
        assert.equal(installStale(root), false)
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
})

void test("a file: copy (install-links) is stale once its sibling's source moves past the install that copied it; a linked sibling never is", async () => {
    const root = mkdtempSync(join(tmpdir(), "starci-file-copies-"))
    try {
        const git = (...args: string[]): void => {
            assert.equal(captureGitSync(["-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c", "commit.gpgsign=false", ...args], root).exitCode, 0)
        }
        git("init", "-q")
        mkdirSync(join(root, "hfs", "runtime"), { recursive: true })
        writeFileSync(join(root, "hfs", "package.json"), '{ "name": "@starci/hfs", "version": "6.17.9" }\n')
        writeFileSync(join(root, "hfs", "runtime", "a.mjs"), "export {}\n")
        const fe = join(root, "fe")
        mkdirSync(join(fe, "node_modules", "@starci", "hfs"), { recursive: true })
        mkdirSync(join(fe, "node_modules", "@starci", "tsconfig-target"), { recursive: true })
        symlinkSync(join(fe, "node_modules", "@starci", "tsconfig-target"), join(fe, "node_modules", "@starci", "tsconfig"), "junction")
        writeFileSync(join(fe, "package-lock.json"), JSON.stringify({ lockfileVersion: 3, packages: { "": {}, "node_modules/@starci/hfs": { version: "5.13.0", resolved: "file:../hfs" }, "node_modules/@starci/tsconfig": { version: "2.0.0", resolved: "file:../tsconfig" }, "node_modules/eslint": { version: "9.0.0", resolved: "https://registry.npmjs.org/eslint/-/eslint-9.0.0.tgz" } } }))
        git("add", ".")
        git("commit", "-q", "-m", "start")
        assert.deepEqual([...fileCopies(fe).keys()], ["@starci/hfs"], "the junction is live; a registry package is no copy")
        const first = await copiesStale(fe)
        assert.equal(first.stale, true, "no install recorded the copy's source")
        writeFileSync(join(fe, "node_modules", ".starci-file-copies"), `${first.digest ?? ""}\n`)
        assert.equal((await copiesStale(fe)).stale, false, "the install recorded the sibling as it is")
        writeFileSync(join(root, "hfs", "runtime", "project-ext.mjs"), "export const extEslintConfigs = []\n")
        git("add", ".")
        git("commit", "-q", "-m", "hfs gains a module")
        assert.equal((await copiesStale(fe)).stale, true, "the lockfile still names the copy the same, yet hfs moved")
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
})

void test("the output of a failed npm run leads with the lines that name a cause, far above npm's closing lines", () => {
    const stdout = ["> prepack", "> npm test", "✖ src/config.spec.ts (496ms)", "Error [ERR_MODULE_NOT_FOUND]: Cannot find module 'project-ext.mjs'", ...Array.from({ length: 30 }, (_, at) => `line ${String(at)}`)].join("\n")
    const text = tail(stdout, "npm error code 1\nnpm error command failed")
    assert.match(text.split("\n")[0] ?? "", /✖ src\/config\.spec\.ts/u)
    assert.match(text, /ERR_MODULE_NOT_FOUND/u)
    assert.match(text, /npm error command failed$/u)
})

void test("a failed npm run says on its first line how it ended and why: its exit code, a kill past its budget, its first cause, or that it printed nothing", () => {
    const killed = npmFailure("lane pull: npm ci", "D:/app", { exitCode: 124, stdout: "", stderr: "timed out after 900s; the process tree was killed", timedOut: true })
    assert.match(killed.split("\n")[0] ?? "", /^lane pull: npm ci in D:\/app exited 124: killed past its time budget \(timeoutMinutes of \.config\/heavy\.yaml/u)
    const silent = npmFailure("lane pull: npm ci", "D:/app", { exitCode: 3_221_225_477, stdout: "", stderr: "", timedOut: false })
    assert.equal(silent, "lane pull: npm ci in D:/app exited 3221225477: npm printed nothing (ended from outside, or out of memory)")
    const full = npmFailure("lane pull: npm ci", "D:/app", { exitCode: 228, stdout: "", stderr: "npm error code ENOSPC\nnpm error syscall write\nnpm error A complete log of this run can be found in: C:/npm/_logs/debug-0.log", timedOut: false }, (file) => (file === "C:/npm/_logs/debug-0.log" ? "1 verbose cli\n2 error code ENOSPC\n3 error errno -28\n" : undefined))
    const lines = full.split("\n")
    assert.equal(lines[0], "lane pull: npm ci in D:/app exited 228: npm error code ENOSPC")
    assert.ok(lines.includes("npm's log C:/npm/_logs/debug-0.log:"), full)
    assert.ok(lines.includes("3 error errno -28"), "the debug log's error lines follow")
})

void test("a failed npm run's text never carries a secret its output printed", () => {
    const token = `ghp_${"a".repeat(36)}`
    const text = npmFailure("lane pull: npm ci", "D:/app", { exitCode: 1, stdout: "", stderr: `npm error 401 Unauthorized: token ${token} rejected`, timedOut: false })
    assert.equal(text.includes(token), false, text)
    assert.match(text, /\[redacted:github-token\]/u)
})

/** A harness checkout nothing was built in: hfs copies seed, seed copies common, and the lockfile of the CLI names an hfs older than the tree's. */
const unbuiltCheckout = (root: string): void => {
    const put = (file: string, value: unknown): void => {
        mkdirSync(dirname(join(root, file)), { recursive: true })
        writeFileSync(join(root, file), typeof value === "string" ? value : JSON.stringify(value))
    }
    const sibling = (name: string, version: string, needs: Readonly<Record<string, string>>): void => {
        const copies = Object.fromEntries(Object.keys(needs).map((need) => [need, `file:../${need.slice("@starci/".length)}`]))
        put(`packages/${name}/package.json`, { name: `@starci/${name}`, version, scripts: { build: "tsc" }, dependencies: needs, devDependencies: copies })
        put(`packages/${name}/package-lock.json`, { lockfileVersion: 3, packages: { "": {}, ...Object.fromEntries(Object.entries(copies).map(([need, resolved]) => [`node_modules/${need}`, { version: needs[need], resolved }])) } })
    }
    put("hfs.json", { kind: "runtime" })
    put(".gitignore", "node_modules/\ndist/\n")
    put(".github/scripts/cli-siblings.mts", readFileSync(new URL("../../../../.github/scripts/cli-siblings.mts", import.meta.url), "utf8"))
    sibling("common", "1.0.4", {})
    sibling("hfs", "6.18.80", { "@starci/seed": "0.3.4" })
    sibling("seed", "0.3.4", { "@starci/common": "1.0.4" })
    sibling("gallery", "0.1.0", { "@starci/hfs": "6.18.80" })
    put("cli/package.json", { name: "starci-harness", version: "1.0.29", scripts: { build: "tsc" }, dependencies: { "@starci/hfs": "6.18.79" } })
    put("cli/package-lock.json", { lockfileVersion: 3, packages: { "": {}, "node_modules/@starci/hfs": { version: "6.18.79" }, "node_modules/@starci/common": { version: "1.0.4" }, "node_modules/@starci/gone": { version: "1.0.0" }, "node_modules/zod": { version: "4.0.0" } } })
}

/** npm as far as an install on the tree needs it: a `file:` sibling is copied as its folder is, and nothing builds on a copy without its `dist`. */
const npmOf = (ran: string[]): DoorHost["capture"] => (argv, cwd) => {
    const [, verb = "", ...args] = argv
    const answer = (exitCode: number, stderr = ""): Promise<ToolRun> => Promise.resolve({ exitCode, stdout: "", stderr, timedOut: false })
    const at = basename(cwd)
    const tarballs = args.filter((arg) => arg.endsWith(".tgz")).map((arg) => basename(arg))
    ran.push([verb, at, ...tarballs].join(" "))
    const manifest = JSON.parse(readFileSync(join(cwd, "package.json"), "utf8")) as { devDependencies?: Record<string, string> }
    const copies = Object.entries(manifest.devDependencies ?? {})
    if (verb === "ci") {
        rmSync(join(cwd, "node_modules"), { recursive: true, force: true })
        for (const [name, spec] of copies) cpSync(join(cwd, spec.slice("file:".length)), join(cwd, "node_modules", name), { recursive: true })
        mkdirSync(join(cwd, "node_modules"), { recursive: true })
        writeFileSync(join(cwd, "node_modules", ".package-lock.json"), readFileSync(join(cwd, "package-lock.json")))
    }
    if (verb === "run") {
        const unbuilt = copies.filter(([name]) => !existsSync(join(cwd, "node_modules", name, "dist"))).map(([name]) => name)
        if (unbuilt.length > 0) return answer(1, `error TS2307: Cannot find module '${unbuilt.join(", ")}'`)
        mkdirSync(join(cwd, "dist"), { recursive: true })
    }
    if (verb === "pack") writeFileSync(join(args.at(-1) ?? "", `${at}.tgz`), "")
    return answer(0)
}

void test("a CLI whose lockfile names an older package than the tree holds is installed on the tree's own, each built after those it copies, in a checkout nothing was built in", async () => {
    const store = ownStore("starci-siblings-ahead-")
    const root = join(store.dir, "checkout")
    try {
        unbuiltCheckout(root)
        for (const args of [["init", "-q"], ["add", "."]]) assert.equal(captureGitSync(args, root).exitCode, 0)
        assert.deepEqual(siblingsAhead(join(root, "cli")), ["@starci/hfs"])
        assert.deepEqual(siblingsAhead(join(root, "packages", "gallery")), [], "the CLI alone follows a release later")
        const ran: string[] = []
        const host = doorOn(steadyMachine(), npmOf(ran))
        const build = (): Promise<void> => buildPackage({ name: "starci-harness", folder: join(root, "cli"), version: "1.0.29", builds: true }, (request) => runOn(host, request))
        await build()
        assert.deepEqual(ran, [
            "ci cli", "ci common", "run common", "pack common", "ci seed", "run seed", "pack seed", "ci hfs", "run hfs", "pack hfs",
            "install cli common.tgz hfs.tgz seed.tgz", "run cli",
        ])
        ran.length = 0
        await build()
        assert.deepEqual(ran, ["run cli"], "nothing moved, so nothing is installed again")
        writeFileSync(join(root, "packages", "seed", "index.ts"), "export {}\n")
        captureGitSync(["add", "."], root)
        await build()
        assert.equal(ran.filter((line) => line.startsWith("install cli")).length, 1, "a package the CLI stands on moved")
        ran.length = 0
        writeFileSync(join(root, "packages", "seed", "index.ts"), "export const seed = 1\n")
        captureGitSync(["add", "."], root)
        await installPackage({ name: "starci-harness", folder: join(root, "cli") }, (request) => runOn(host, request), true)
        assert.deepEqual(ran, ["ci cli", "pack common", "pack seed", "pack hfs", "install cli common.tgz hfs.tgz seed.tgz"], "a gate that has built them packs them as they are")
    } finally {
        store.remove()
    }
})
