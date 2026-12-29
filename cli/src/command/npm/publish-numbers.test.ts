// `starci npm publish-local` chooses the number of a harness copy: package.json keeps X.Y.Z, the copy is X.Y.Z-dev.N, the next one free, never replaced. A number
// another publish took is left to it, siblings are pinned at dev builds, and the report says where each copy came from. An app's packages keep their rules.
// Built with the CLI, run by `npm test`.
import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { captureGitSync } from "../../shared/git.js"
import type { WorkspacePackage } from "../../shared/workspace.js"
import type { NpmCopy } from "../../shared/packages/npm-copy.js"
import { sourceDigest } from "../../shared/packages/pack-stamped.js"
import { claimNumber, pinRows, planOne, provenanceLine, provenanceOf, publishOne } from "./publish-local.js"
import type { PublishIo } from "./publish-local.js"

const refusal = (code: string) => (error: unknown) => error instanceof Error && "code" in error && error.code === code

const temp = (t: test.TestContext, name: string): string => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), name)))
    t.after(() => {
        rmSync(dir, { recursive: true, force: true })
    })
    return dir
}

const pkgAt = (root: string, dir: string, manifest: Record<string, unknown> & { readonly name: string; readonly version: string }): WorkspacePackage => {
    mkdirSync(join(root, dir), { recursive: true })
    writeFileSync(join(root, dir, "package.json"), `${JSON.stringify(manifest, null, 2)}\n`)
    return { dir: join(root, dir), relativeDir: dir, name: manifest.name, version: manifest.version, private: false, scripts: {}, requires: {}, peers: {}, fileDependencies: [], builtFrom: [], dependsOn: [], entries: [], hasTsconfig: false, hasEslintConfig: false, workspaceRoot: false }
}

const commit = (root: string): void => {
    assert.equal(captureGitSync(["init", "-q", "-b", "lane/x", root], root).exitCode, 0)
    assert.equal(captureGitSync(["-C", root, "add", "."], root).exitCode, 0)
    assert.equal(captureGitSync(["-C", root, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", "x"], root).exitCode, 0)
}

const asked = (listed: readonly string[] | undefined, served?: NpmCopy) => ({ served: () => Promise.resolve(served), listed: listed === undefined ? undefined : () => Promise.resolve(listed) })

/** A registry in memory: it refuses a version it holds, and records what was asked of it. */
const fakeRegistry = (held: string[] = []) => {
    const state = { held: new Set(held), manifests: [] as string[], unpublished: [] as string[], gitHeads: [] as (string | undefined)[] }
    const io: PublishIo = {
        pack: (given) => {
            state.gitHeads.push(given.gitHead)
            return Promise.resolve(given.edit?.(`${JSON.stringify({ name: given.pkg.name, version: given.pkg.version, dependencies: { "@starci/hfs": "6.0.0" } })}\n`) ?? "")
        },
        loads: () => Promise.resolve(),
        listed: (name) => Promise.resolve([...state.held].filter((one) => one.startsWith(`${name}@`)).map((one) => one.slice(name.length + 1))),
        publish: (given) => {
            const key = `${given.name}@${given.version}`
            if (state.held.has(key)) return Promise.reject(new Error(`npm publish of ${key} failed:\nnpm error code E409\nnpm error 409 Conflict - this package is already present`))
            state.held.add(key)
            state.manifests.push(given.tarball)
            return Promise.resolve()
        },
        unpublish: (name, version) => {
            state.unpublished.push(`${name}@${version}`)
            return Promise.resolve()
        },
    }
    return { state, io }
}

void test("the number is one past the highest the registry lists of the release, holes and other releases aside", async (t) => {
    const root = temp(t, "starci-numbers-")
    const pkg = pkgAt(root, "packages/x", { name: "@starci/x", version: "1.2.3" })
    commit(root)
    const row = await planOne(root, pkg, asked(["1.2.2-dev.9", "1.2.3-dev.1", "1.2.3-dev.4"]), "harness")
    assert.equal(row.version, "1.2.3-dev.5")
    assert.equal(row.release, "1.2.3")
    assert.equal(row.replaces, false, "a harness copy is never replaced")
    assert.equal((await planOne(root, pkg, asked([]), "harness")).version, "1.2.3-dev.1")
    assert.equal((await planOne(root, pkg, asked(undefined), "harness")).version, "1.2.3-dev.N", "a registry that is down names no number")
})

void test("a committed -dev.N counts as its release; npm serving the release with other content is refused, with the same it is not", async (t) => {
    const root = temp(t, "starci-numbers-")
    const pkg = pkgAt(root, "packages/x", { name: "@starci/x", version: "1.2.3-dev.2" })
    commit(root)
    assert.equal((await planOne(root, pkg, asked(["1.2.3-dev.2"]), "harness")).version, "1.2.3-dev.3")
    await assert.rejects(planOne(root, pkg, asked([], { integrity: "x", source: "b".repeat(64) }), "harness"), (error: unknown) => refusal("PUBLISH_LOCAL_VERSION_TAKEN")(error) && error instanceof Error && error.message.includes("@starci/x@1.2.3 ") && error.message.includes("raise the version"))
    const same = { integrity: "x", source: await sourceDigest(root, "packages/x") }
    assert.equal((await planOne(root, pkg, asked([], same), "harness")).npm, "same source")
})

void test("an app's package keeps its committed version and replaces its copy by an unpublish", async (t) => {
    const root = temp(t, "starci-numbers-")
    const pkg = pkgAt(root, "packages/x", { name: "@starci/x", version: "1.2.3" })
    commit(root)
    const row = await planOne(root, pkg, asked(["1.2.3"]), "app")
    assert.equal(row.version, "1.2.3")
    assert.equal(row.release, undefined)
    assert.equal(row.replaces, true)
    const { state, io } = fakeRegistry(["@starci/x@1.2.3"])
    const replacing: PublishIo = { ...io, unpublish: (name, version, npmrc, scratch, port) => { state.held.delete(`${name}@${version}`); return io.unpublish(name, version, npmrc, scratch, port) } }
    assert.equal(await publishOne({ pkg, root, row, port: 1, npmrc: "n", claims: temp(t, "starci-claims-"), moved: new Map(), done: [] }, replacing), "1.2.3")
    assert.deepEqual(state.unpublished, ["@starci/x@1.2.3"])
    assert.deepEqual(state.gitHeads, [undefined])
})

void test("two publishes that planned one number both succeed under different numbers, and nothing is unpublished", async (t) => {
    const root = temp(t, "starci-numbers-")
    const pkg = pkgAt(root, "packages/x", { name: "@starci/x", version: "1.2.3" })
    commit(root)
    const row = await planOne(root, pkg, asked([]), "harness")
    const { state, io } = fakeRegistry()
    const claims = temp(t, "starci-claims-")
    const given = { pkg, root, row, port: 1, npmrc: "n", claims, done: [], gitHead: "abc" }
    const both = await Promise.all([publishOne({ ...given, moved: new Map() }, io), publishOne({ ...given, moved: new Map() }, io)])
    assert.deepEqual(both.toSorted((left, right) => left.localeCompare(right)), ["1.2.3-dev.1", "1.2.3-dev.2"])
    assert.deepEqual(state.unpublished, [])
    assert.deepEqual(state.manifests.map((text) => (JSON.parse(text) as { version: string }).version).toSorted((left, right) => left.localeCompare(right)), ["1.2.3-dev.1", "1.2.3-dev.2"])
    assert.deepEqual(state.gitHeads, ["abc", "abc", "abc"])
})

void test("a registry that refuses every number ends in a refusal, and another failure is not retried", async (t) => {
    const root = temp(t, "starci-numbers-")
    const pkg = pkgAt(root, "packages/x", { name: "@starci/x", version: "1.2.3" })
    commit(root)
    const row = await planOne(root, pkg, asked([]), "harness")
    let tries = 0
    const always: PublishIo = { ...fakeRegistry().io, publish: () => { tries += 1; return Promise.reject(new Error("E409 Conflict")) } }
    const given = { pkg, root, row, port: 1, npmrc: "n", done: [] }
    await assert.rejects(publishOne({ ...given, claims: temp(t, "starci-claims-"), moved: new Map() }, always), refusal("PUBLISH_LOCAL_NUMBER_TAKEN"))
    assert.equal(tries, 5)
    tries = 0
    const broken: PublishIo = { ...always, publish: () => { tries += 1; return Promise.reject(new Error("E500")) } }
    await assert.rejects(publishOne({ ...given, claims: temp(t, "starci-claims-"), moved: new Map() }, broken), /E500/)
    assert.equal(tries, 1)
})

void test("a number that moved is pinned by the copies after it; a copy already published with the old one refuses the run", async (t) => {
    const root = temp(t, "starci-numbers-")
    const hfs = pkgAt(root, "packages/hfs", { name: "@starci/hfs", version: "6.0.0" })
    const cli = pkgAt(root, "cli", { name: "starci-harness", version: "1.0.0", dependencies: { "@starci/hfs": "6.0.0" } })
    commit(root)
    const rows = await pinRows([await planOne(root, hfs, asked([]), "harness"), await planOne(root, cli, asked([]), "harness")], [cli, hfs], () => Promise.resolve([]), () => [])
    const [hfsRow, cliRow] = rows
    assert.ok(hfsRow !== undefined && cliRow !== undefined)
    const claims = temp(t, "starci-claims-")
    const moved = new Map<string, string>()
    const { state, io } = fakeRegistry(["@starci/hfs@6.0.0-dev.1"])
    assert.equal(await publishOne({ pkg: hfs, root, row: hfsRow, port: 1, npmrc: "n", claims, moved, done: [] }, io), "6.0.0-dev.2")
    await publishOne({ pkg: cli, root, row: cliRow, port: 1, npmrc: "n", claims, moved, done: [hfsRow] }, io)
    assert.equal((JSON.parse(state.manifests.at(-1) ?? "{}") as { dependencies: Record<string, string> }).dependencies["@starci/hfs"], "6.0.0-dev.2")
    const late = fakeRegistry(["@starci/hfs@6.0.0-dev.1"])
    await assert.rejects(publishOne({ pkg: hfs, root, row: hfsRow, port: 1, npmrc: "n", claims: temp(t, "starci-claims-"), moved: new Map(), done: [cliRow] }, late.io), (error: unknown) => refusal("PUBLISH_LOCAL_NUMBER_TAKEN")(error) && error instanceof Error && error.message.includes("starci-harness"))
})

void test("a claimed number is nobody else's, and a claim looks past what the registry lists", (t) => {
    const claims = temp(t, "starci-claims-")
    assert.equal(claimNumber(claims, "@starci/x", "1.2.3", ["1.2.3-dev.3"]), "1.2.3-dev.4")
    assert.equal(claimNumber(claims, "@starci/x", "1.2.3", ["1.2.3-dev.3"]), "1.2.3-dev.5")
})

void test("siblings of the batch are pinned at their dev versions, ranges too; one outside at its newest dev build, else named in a warning", async (t) => {
    const root = temp(t, "starci-numbers-")
    const hfs = pkgAt(root, "packages/hfs", { name: "@starci/hfs", version: "6.0.1" })
    const canon = pkgAt(root, "packages/canon", { name: "@starci/canon", version: "3.0.0", peerDependencies: { "@starci/hfs": "~6.0.0" } })
    const cli = pkgAt(root, "cli", { name: "starci-harness", version: "1.0.0", dependencies: { "@starci/hfs": "6.0.0", "@starci/seed": "0.3.0" } })
    const seed = pkgAt(root, "packages/seed", { name: "@starci/seed", version: "0.4.0" })
    commit(root)
    const all = [cli, hfs, canon, seed]
    const listed = (name: string) => Promise.resolve(name === "@starci/hfs" ? ["6.0.0", "6.0.1-dev.2", "6.0.1-dev.10"] : ["0.3.0"])
    const never = () => Promise.resolve(false)
    const plan = async (pkg: WorkspacePackage) => planOne(root, pkg, asked(await listed(pkg.name)), "harness")

    const batch = await pinRows([await plan(hfs), await plan(canon)], all, listed, () => [], never)
    assert.deepEqual(batch[1]?.pins, ["@starci/hfs ~6.0.0 -> 6.0.1-dev.11"])

    const [alone] = await pinRows([await plan(cli)], all, listed, () => [], never)
    assert.equal(alone?.pinned.get("@starci/hfs"), "6.0.1-dev.10", "the newest dev build of a release nobody serves")
    assert.equal(alone.pinned.has("@starci/seed"), false)
    assert.equal(alone.warnings?.length, 1)
    assert.match(alone.warnings[0] ?? "", /@starci\/seed@0\.4\.0/u)

    const [served] = await pinRows([await plan(cli)], all, listed, () => [], (name, version) => Promise.resolve(name === "@starci/hfs" && version === "6.0.1"))
    assert.equal(served?.pinned.has("@starci/hfs"), false, "npm serves the committed version: today's rule, which pins it only when the registry lists it")
})

void test("the provenance line names the copy, its branch and commit, and says when the folder has uncommitted changes", async (t) => {
    const root = temp(t, "starci-numbers-")
    const pkg = pkgAt(root, "packages/x", { name: "@starci/x", version: "1.2.3" })
    commit(root)
    const clean = await provenanceOf(root, pkg)
    assert.match(clean.commit, /^[0-9a-f]{40}$/u)
    assert.equal(provenanceLine("@starci/x", "1.2.3-dev.1", clean), `@starci/x@1.2.3-dev.1 from lane/x at ${clean.commit.slice(0, 10)}`)
    writeFileSync(join(pkg.dir, "new.ts"), "export {}\n")
    assert.match(provenanceLine("@starci/x", "1.2.3-dev.1", await provenanceOf(root, pkg)), /, uncommitted changes$/u)
})

void test("a harness copy keeps the exact dev pin of a sibling outside the batch, and a range the newest listed prerelease does not meet is said in one line", async (t) => {
    const root = temp(t, "starci-numbers-")
    const grammar = pkgAt(root, "packages/eslint-grammar", { name: "@starci/eslint-grammar", version: "0.64.22" })
    const exact = pkgAt(root, "packages/exact", { name: "@starci/exact", version: "1.0.0", dependencies: { "@starci/eslint-grammar": "0.64.22-dev.6" } })
    const ranged = pkgAt(root, "packages/ranged", { name: "@starci/ranged", version: "1.0.0", peerDependencies: { "@starci/eslint-grammar": "~0.64.0" } })
    const all = [grammar, exact, ranged]
    commit(root)
    const registry = (versions: readonly string[]) => (name: string): Promise<readonly string[]> => Promise.resolve(name === "@starci/eslint-grammar" ? versions : [])
    const plan = async (pkg: WorkspacePackage, listed: (name: string) => Promise<readonly string[]>) => planOne(root, pkg, { served: () => Promise.resolve(undefined), listed }, "harness")
    const npm = (_name: string, version: string): Promise<boolean> => Promise.resolve(version === "0.64.22")
    const rowsOf = async (versions: readonly string[], pkgs: readonly WorkspacePackage[]) => {
        const listed = registry(versions)
        return pinRows(await Promise.all(pkgs.map((pkg) => plan(pkg, listed))), all, listed, () => [], npm)
    }

    const [kept] = await rowsOf(["0.64.22", "0.64.22-dev.6"], [exact])
    assert.deepEqual([kept?.pins, kept?.warnings], [[], []])
    const [unreleased] = await pinRows([await plan(exact, registry(["0.64.22-dev.6", "0.64.22-dev.9"]))], all, registry(["0.64.22-dev.6", "0.64.22-dev.9"]), () => [], () => Promise.resolve(false))
    assert.deepEqual(unreleased?.pins, [], "the dev pin stands while nobody serves the release either")

    const [behind] = await rowsOf(["0.64.22", "0.64.23-dev.1"], [ranged])
    assert.deepEqual(behind?.pins, [])
    assert.deepEqual(behind.warnings, ["@starci/ranged requires @starci/eslint-grammar ~0.64.0, which does not admit 0.64.23-dev.1, the newest copy the local registry lists: to install the two together, publish them together (--package @starci/ranged --package @starci/eslint-grammar)"])
    const [level] = await rowsOf(["0.64.22-dev.6", "0.64.22"], [ranged])
    assert.deepEqual(level?.warnings, [], "the newest listed copy is a release the range admits")
    const [together] = await rowsOf(["0.64.22", "0.64.23-dev.1"], [ranged, grammar])
    assert.deepEqual(together?.warnings, [], "published together, the range is rewritten")
})
