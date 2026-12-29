// The record of `check esm-dist` (shared/release/built-packages.ts, contexts/lane/cache/harness.yaml): it stands on what the packages it loads ship, so an unchanged tree installs and builds
// nothing for it, a package whose built files moved is judged, and one whose source moved alone is not. Through the real plan, keys, records and gate loop, with a runner that keeps what ran.
import assert from "node:assert/strict"
import { rmSync } from "node:fs"
import { join } from "node:path"
import test from "node:test"
import { recordFile } from "../../shared/release/check-cache.js"
import { gateOnce, harnessLike, manifest } from "../../shared/release/check-cache-fixture.js"
import type { FakeRun, Repo } from "../../shared/release/check-cache-fixture.js"
import { ESM_DIST } from "../../shared/release/harness-gate.js"

const LOADS = "check ."
const shipped = (name: string, extra: object = {}): string => manifest(name, { build: "tsc" }, { type: "module", main: "./dist/index.js", files: ["dist", "!dist/**/*.spec.*", "migrations", "README.md", "CHANGELOG.md"], ...extra })
const pins = (version: string, side = "be"): string => `pins:\n  '@starci/bus': {version: ${version}, group: starci, side: be, install: registry}\n  '@starci/mail': {version: 1.0.0, group: starci, side: ${side}, install: registry}\n`
const READS: FakeRun["reads"] = Object.fromEntries(["bus", "common", "mail", "jest-preset"].map((name) => [`build packages/${name}`, [`r packages/${name}/src/index.ts`]]))

/** The fixture with what the check loads: bus, which has common as its sibling; mail; and the preset. */
const withLoaded = (): Repo => {
    const repo = harnessLike()
    repo.commit({
        "contexts/package/stack/pins.yaml": pins("1.0.0"),
        "cli/src/command/check/esm-dist.ts": 'import { listed } from "./listed.js"\nexport const check = listed\n',
        "cli/src/command/check/listed.ts": "export const listed = 1\n",
        "packages/common/package.json": shipped("@starci/common"),
        "packages/common/src/index.ts": "export const common = 1\n",
        "packages/bus/package.json": shipped("@starci/bus", { dependencies: { "@starci/common": "1.0.0" }, devDependencies: { "@starci/common": "file:../common" } }),
        "packages/bus/src/index.ts": "export const bus = 1\n",
        "packages/bus/migrations/0001.sql": "select 1;\n",
        "packages/bus/README.md": "# bus\n",
        "packages/mail/package.json": shipped("@starci/mail"),
        "packages/mail/src/index.ts": "export const mail = 1\n",
        "packages/jest-preset/package.json": manifest("@starci/jest-preset", { build: "tsc" }, { files: ["dist"] }),
        "packages/jest-preset/src/index.ts": "export const preset = 1\n",
    })
    return repo
}

/** What a gate that ends with the check runs after `change`, over a tree whose every step has a record. */
const ranAfter = async (change: Readonly<Record<string, string>>, before: (repo: Repo) => void = () => undefined): Promise<readonly string[]> => {
    const repo = withLoaded()
    const options = { reads: READS, light: [ESM_DIST] }
    try {
        const first = await gateOnce(repo, options)
        assert.ok(first.ran.includes(LOADS), "without a record it is judged")
        assert.ok(first.written.files.includes(recordFile("esm-dist", "packages")))
        repo.commit()
        before(repo)
        repo.commit(change)
        const { ran } = await gateOnce(repo, options)
        repo.commit()
        assert.deepEqual((await gateOnce(repo, options)).ran, [], "the gate after it runs nothing, installs nothing and builds nothing")
        return ran
    } finally {
        repo.done()
    }
}

void test("an unchanged tree runs nothing for the check, nor for a version, prose or a pin that changes no list", async () => {
    assert.deepEqual(await ranAfter({}), [])
    const raised = { "packages/bus/README.md": "# the bus\n", "packages/bus/package.json": shipped("@starci/bus", { version: "1.0.1", dependencies: { "@starci/common": "1.0.0" }, devDependencies: { "@starci/common": "file:../common" } }) }
    assert.deepEqual(await ranAfter({ "contexts/package/stack/pins.yaml": pins("1.0.1"), ...raised }), [])
})

void test("a package whose built files moved is judged, its sibling and the preset too", async () => {
    for (const name of ["bus", "common", "jest-preset"]) {
        const ran = await ranAfter({ [`packages/${name}/src/index.ts`]: `export const ${name.replace("-", "")} = 2\n` })
        assert.ok(ran.includes(LOADS), name)
        assert.ok(ran.includes("install packages/mail"), "what it loads is prepared when it runs; an equal build of it is taken from the store")
    }
})

void test("a source that moved and wrote the same files runs its own build and not the check, and nothing else is installed for it", async () => {
    const ran = await ranAfter({ "packages/bus/src/index.ts": "// a word\nexport const bus = 1\n" })
    assert.ok(!ran.includes(LOADS))
    assert.ok(!ran.includes("install packages/mail"), ran.join(", "))
})

void test("what else a package ships, the code of the check, and another list of packages are judged", async () => {
    assert.ok((await ranAfter({ "packages/bus/migrations/0001.sql": "select 2;\n" })).includes(LOADS))
    assert.ok((await ranAfter({ "cli/src/command/check/listed.ts": "export const listed = 2\n" })).includes(LOADS), "a file the check imports")
    assert.ok((await ranAfter({ "contexts/package/stack/pins.yaml": pins("1.0.0", "fe") })).includes(LOADS), "mail is a front-end package now")
})

void test("a package whose output no trusted record speaks for is built and looked at; a red check keeps no record", async () => {
    const lost = await ranAfter({}, (repo) => { rmSync(join(repo.root, recordFile("build", "packages/bus"))) })
    assert.ok(lost.includes("build packages/bus"))
    assert.ok(!lost.includes(LOADS), "its files are the ones the record names")
    const repo = withLoaded()
    try {
        const { gate, written } = await gateOnce(repo, { reads: READS, light: [ESM_DIST], red: [LOADS] })
        assert.equal(gate.verdict, "red")
        assert.ok(!written.files.includes(recordFile("esm-dist", "packages")))
    } finally {
        repo.done()
    }
})
