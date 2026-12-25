// The app side of the local registry: the argument forms, the pin edits an install and its restore make.
// Real files in a scratch folder with the state base pointed at a temp folder; built with the CLI, run by `npm test`.
import assert from "node:assert/strict"
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { captureGitSync } from "../../shared/git.js"
import { restoreLocal } from "./install-local.js"
import { parseRequested, withPin, writeInstallRecord } from "../../shared/packages/local-install.js"
import { isHarnessPackage, packageName, pinsOf, parseManifest } from "../../shared/packages/packages.js"
import { installRecordFile, readInstallRecord } from "../../shared/packages/dev-local.js"

void test("a package argument is a name, scoped or not, with an optional version", () => {
    assert.deepEqual(parseRequested("grammar"), { name: "@starci/grammar", version: undefined })
    assert.deepEqual(parseRequested("@starci/grammar"), { name: "@starci/grammar", version: undefined })
    assert.deepEqual(parseRequested("hfs@6.0.5"), { name: "@starci/hfs", version: "6.0.5" })
    assert.deepEqual(parseRequested("@starci/hfs@6.0.5"), { name: "@starci/hfs", version: "6.0.5" })
})

void test("a pin is raised in the file's own indent and line ending, and put back to the exact original text", () => {
    const original = '{\n    "name": "app",\n    "dependencies": {\n        "@starci/grammar": "0.25.0"\n    }\n}\n'
    const raised = withPin(original, "dependencies", "@starci/grammar", "0.25.1")
    assert.equal(raised, original.replace("0.25.0", "0.25.1"))
    assert.equal(withPin(raised, "dependencies", "@starci/grammar", "0.25.0"), original)
    const crlf = original.replaceAll("\n", "\r\n")
    assert.equal(withPin(crlf, "dependencies", "@starci/grammar", "0.25.1"), crlf.replace("0.25.0", "0.25.1"))
})

void test("an override an install added is removed again, with the emptied overrides field", () => {
    const original = '{\n  "name": "app"\n}\n'
    const added = withPin(original, "overrides", "@starci/hfs", "6.0.5")
    assert.match(added, /"overrides": \{\s+"@starci\/hfs": "6\.0\.5"\s+\}/u)
    assert.equal(withPin(added, "overrides", "@starci/hfs", null), original)
})

const scratch = (t: { after: (fn: () => void) => void }): string => {
    const base = realpathSync(mkdtempSync(join(tmpdir(), "starci-install-local-")))
    const before = process.env.STARCI_LOCAL_ROOT
    process.env.STARCI_LOCAL_ROOT = join(base, "state")
    t.after(() => {
        if (before === undefined) delete process.env.STARCI_LOCAL_ROOT
        else process.env.STARCI_LOCAL_ROOT = before
        rmSync(base, { recursive: true, force: true })
    })
    const root = join(base, "app")
    mkdirSync(root, { recursive: true })
    assert.equal(captureGitSync(["init", "-q", "-b", "main", root], base).exitCode, 0)
    return root
}

void test("the CLI's own unscoped name resolves: the packages of the harness are the @starci scope and starci-harness", () => {
    assert.equal(packageName("starci-harness"), "starci-harness")
    assert.equal(packageName("hfs"), "@starci/hfs")
    assert.equal(isHarnessPackage("starci-harness"), true)
    assert.equal(isHarnessPackage("@starci/hfs"), true)
    assert.equal(isHarnessPackage("starci-harness-extra"), false)
    assert.equal(isHarnessPackage("react"), false)
    assert.deepEqual(parseRequested("starci-harness"), { name: "starci-harness", version: undefined })
    assert.deepEqual(parseRequested("starci-harness@1.1.0-alpha.91"), { name: "starci-harness", version: "1.1.0-alpha.91" })
    const manifest = parseManifest('{"devDependencies":{"starci-harness":"1.1.0-alpha.90","@starci/hfs":"6.2.1","react":"19.0.0"}}', "package.json")
    assert.deepEqual(
        pinsOf(manifest, "package.json").map((pin) => pin.name),
        ["starci-harness", "@starci/hfs"],
    )
})

void test("the install record lands in the untracked tool cache, never in .starcistacks, and reads back", (t) => {
    const root = scratch(t)
    const cache = join(root, "..", "tool-cache")
    const before = process.env.STARCI_CACHE_HOME
    process.env.STARCI_CACHE_HOME = cache
    t.after(() => {
        if (before === undefined) delete process.env.STARCI_CACHE_HOME
        else process.env.STARCI_CACHE_HOME = before
    })
    const file = installRecordFile(root)
    assert.ok(file.startsWith(cache), `${file} is under the tool cache ${cache}`)
    assert.ok(!file.includes(".starcistacks"))
    assert.equal(readInstallRecord(root), undefined)
    const record = { schema: "starci/deps-install-local" as const, registry: "http://127.0.0.1:4873", packages: [{ name: "starci-harness", version: "1.1.0-alpha.91", pins: [{ file: "package.json", field: "devDependencies", spec: "1.1.0-alpha.90" }] }] }
    writeInstallRecord(root, record)
    assert.deepEqual(readInstallRecord(root), record)
    assert.equal(existsSync(join(root, ".starcistacks")), false)
})

void test("--restore without a record: uncommitted local pins go back with git; committed ones are named with what to edit by hand", async (t) => {
    const root = scratch(t)
    const git = (...args: string[]): void => {
        const run = captureGitSync(["-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c", "commit.gpgsign=false", ...args], root)
        assert.equal(run.exitCode, 0, run.stderr)
    }
    const put = (version: string, host: string): void => {
        writeFileSync(join(root, "package.json"), `${JSON.stringify({ name: "app", devDependencies: { "@starci/hfs": version, "@starci/tsconfig": "2.1.1" } }, null, 2)}\n`)
        const resolved = `${host}/@starci/hfs/-/hfs-${version}.tgz`
        writeFileSync(join(root, "package-lock.json"), `${JSON.stringify({ lockfileVersion: 3, packages: { "node_modules/@starci/hfs": { version, resolved } } }, null, 2)}\n`)
    }
    put("6.2.2", "https://registry.npmjs.org")
    git("add", ".")
    git("commit", "-q", "-m", "npm pins")
    put("6.2.3", "http://127.0.0.1:4873")
    const refused = (check: (message: string) => void) => (error: { code?: string; message?: string }): boolean => {
        assert.equal(error.code, "INSTALL_LOCAL_NO_RECORD")
        check(error.message ?? "")
        return true
    }
    await assert.rejects(restoreLocal(root), refused((message) => { assert.match(message, /and HEAD does not\..*any other edit there stays/su); assert.doesNotMatch(message, /git checkout/u) }))
    git("commit", "-q", "-am", "local pins")
    await assert.rejects(restoreLocal(root), refused((message) => {
        assert.match(message, /and so does HEAD: git checkout gives the same lines back\. By hand:/u)
        assert.match(message, /1\. set each pin to a version npm serves .*: package\.json devDependencies @starci\/hfs 6\.2\.3$/mu)
        assert.match(message, /2\. delete .*: package-lock\.json:\d+$/mu)
        assert.match(message, /3\. run starci npm install <name>@<that version>/u)
    }))
})
