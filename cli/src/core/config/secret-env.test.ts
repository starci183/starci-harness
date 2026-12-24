// The host secret file is `<harness root>/.config/secret.env`, the one place. The age identity an app's sealed members open
// with, found by a CLI the app installs: the installed copy carries no secret.env,
// so the harness home above the app (the nearest ancestor `.claude` that is a harness checkout) is looked in next. The key is a
// fixture written by this test; no real secret.env is read. Built with the CLI, run by `npm test`.
import assert from "node:assert/strict"
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { isolatedHostFixture } from "../state/isolated-host-fixture.js"
import { dirname, join } from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"
import { readMachines } from "../services/machines.js"
import { loadPolicy } from "./policy.js"
import { harnessHomeOf, hostAgeIdentity, lookupSecret, mainCheckoutOf, secretEnvFiles, secretEnvIn, secretHome } from "./secret-env.js"

const FIXTURE_KEY = `AGE-SECRET-KEY-1${"Q".repeat(58)}`
const OWN_KEY = `AGE-SECRET-KEY-1${"P".repeat(58)}`

/** Writes a fixture host secret file of the harness root `root`: `<root>/.config/secret.env`. */
const put = (root: string, text: string): void => {
    mkdirSync(join(root, ".config"), { recursive: true })
    writeFileSync(secretEnvIn(root), text)
}

/** The files that make `dir` a harness checkout. */
const checkout = (dir: string): void => {
    mkdirSync(join(dir, "cli"), { recursive: true })
    writeFileSync(join(dir, "cli", "package.json"), "{}\n")
    mkdirSync(join(dir, "contexts"), { recursive: true })
    writeFileSync(join(dir, "contexts", "README.md"), "# fixture\n")
    mkdirSync(join(dir, "packages"), { recursive: true })
}

/** A host with a harness home at `<root>/.claude` and an app below it; `installed` is the root of the CLI the app installed. */
const host = (t: { after: (fn: () => void) => void }): { readonly root: string; readonly home: string; readonly installed: string; readonly app: string } => {
    const root = isolatedHostFixture("starci-age-home-")
    const home = join(root, ".claude")
    checkout(home)
    const app = join(root, "lanes", "app")
    const installed = join(app, "node_modules", "starci-harness")
    mkdirSync(installed, { recursive: true })
    const saved = process.env.SOPS_AGE_KEY
    delete process.env.SOPS_AGE_KEY
    t.after(() => {
        if (saved !== undefined) process.env.SOPS_AGE_KEY = saved
        rmSync(root, { recursive: true, force: true })
    })
    return { root, home, installed, app }
}

void test("an app's installed CLI looks for the age identity in its own secret.env, then the harness home's", (t) => {
    const { home, installed, app } = host(t)
    assert.equal(harnessHomeOf(app), home)
    assert.deepEqual(secretEnvFiles(app, installed), [secretEnvIn(installed), secretEnvIn(home)])
    put(home, `# host secrets\nSOPS_AGE_KEY=${FIXTURE_KEY}\n`)
    const identity = hostAgeIdentity(app, installed)
    assert.equal(identity.label, `${secretEnvIn(installed)}, then ${secretEnvIn(home)}`)
    assert.ok(identity.read() === FIXTURE_KEY, "the harness home's SOPS_AGE_KEY is the identity")
    assert.equal(identity.label, secretEnvIn(home))
    assert.ok(!identity.label.includes("AGE-SECRET-KEY"), "no label carries the key")
})

void test("the CLI's own secret.env wins over the harness home's, and the environment over both", (t) => {
    const { home, installed, app } = host(t)
    put(home, `SOPS_AGE_KEY=${FIXTURE_KEY}\n`)
    put(installed, `SOPS_AGE_KEY=${OWN_KEY}\n`)
    const own = hostAgeIdentity(app, installed)
    assert.ok(own.read() === OWN_KEY)
    assert.equal(own.label, secretEnvIn(installed))
    process.env.SOPS_AGE_KEY = FIXTURE_KEY
    const fromEnv = hostAgeIdentity(app, installed)
    assert.ok(fromEnv.read() === FIXTURE_KEY)
    assert.equal(fromEnv.label, "the environment")
    delete process.env.SOPS_AGE_KEY
})

void test("with no harness home and no secret.env the host reads nothing, and a home equal to the CLI's own is listed once", (t) => {
    const { root, home, installed } = host(t)
    const outside = join(root, "elsewhere")
    mkdirSync(outside)
    rmSync(home, { recursive: true, force: true })
    const nothing = hostAgeIdentity(outside, installed)
    assert.deepEqual(secretEnvFiles(outside, installed), [secretEnvIn(installed)])
    assert.ok(nothing.read() === undefined, "An isolated checkout must not return an identity")
    assert.equal(nothing.label, secretEnvIn(installed))
    // a CLI run from the harness checkout itself: its own secret.env is the home's
    checkout(installed)
    assert.deepEqual(secretEnvFiles(installed, installed), [secretEnvIn(installed)])
})

void test("a lane-built CLI in a linked worktree finds the owner's secret.env in the main checkout of its repository, wherever it runs", (t) => {
    const { root, home, installed } = host(t)
    rmSync(home, { recursive: true, force: true })
    const main = join(root, "main")
    checkout(main)
    // the files git keeps for a linked worktree: <main>/.git/worktrees/lane/commondir and <lane>/.git
    const admin = join(main, ".git", "worktrees", "lane")
    mkdirSync(admin, { recursive: true })
    writeFileSync(join(admin, "commondir"), "../..\n")
    const lane = join(root, "lanes", "lane")
    mkdirSync(lane, { recursive: true })
    writeFileSync(join(lane, ".git"), `gitdir: ${admin}\n`)
    const outside = join(root, "elsewhere")
    mkdirSync(outside)
    assert.equal(mainCheckoutOf(lane), main)
    assert.equal(mainCheckoutOf(main), undefined, "a main checkout has a .git folder, not a worktree file")
    assert.equal(mainCheckoutOf(installed), undefined, "a folder outside git has none")
    assert.deepEqual(secretEnvFiles(outside, lane), [secretEnvIn(lane), secretEnvIn(main)])
    put(main, `SOPS_AGE_KEY=${FIXTURE_KEY}\n`)
    const identity = hostAgeIdentity(outside, lane)
    assert.ok(identity.read() === FIXTURE_KEY, "the main checkout's SOPS_AGE_KEY is the identity")
    assert.equal(identity.label, secretEnvIn(main))
    // a worktree whose main checkout is not a harness checkout adds nothing
    rmSync(join(main, "packages"), { recursive: true, force: true })
    assert.deepEqual(secretEnvFiles(outside, lane), [secretEnvIn(lane)])
})

void test("every host secret is read like the age identity: an installed CLI run below the harness home reads the home's secret.env", (t) => {
    const { home, installed, app } = host(t)
    const saved = { cwd: process.cwd(), token: process.env.TELEGRAM_BOT_TOKEN }
    delete process.env.TELEGRAM_BOT_TOKEN
    t.after(() => {
        if (saved.token !== undefined) process.env.TELEGRAM_BOT_TOKEN = saved.token
    })
    process.chdir(app)
    try {
        assert.equal(lookupSecret("TELEGRAM_BOT_TOKEN", installed), undefined)
        put(home, "TELEGRAM_BOT_TOKEN=fixture-from-home\n")
        assert.deepEqual(lookupSecret("TELEGRAM_BOT_TOKEN", installed), { value: "fixture-from-home", source: "secret.env" })
        put(installed, "TELEGRAM_BOT_TOKEN=fixture-own\n")
        assert.equal(lookupSecret("TELEGRAM_BOT_TOKEN", installed)?.value, "fixture-own", "the CLI's own secret.env wins")
    } finally {
        // back out of the fixture before its folder is removed (Windows refuses to remove the working folder)
        process.chdir(saved.cwd)
    }
})

void test("the host secret file lives in .config/ alone: a secret.env at the harness root is never read", (t) => {
    const { home, installed, app } = host(t)
    assert.equal(secretEnvIn(home), join(home, ".config", "secret.env"))
    writeFileSync(join(home, "secret.env"), `SOPS_AGE_KEY=${FIXTURE_KEY}\n`)
    writeFileSync(join(installed, "secret.env"), `SOPS_AGE_KEY=${OWN_KEY}\n`)
    assert.ok(hostAgeIdentity(app, installed).read() === undefined, "the old root path is no fallback")
    assert.match(secretHome("TELEGRAM_BOT_TOKEN"), /\.config\/secret\.env \(see \.config\.example\/secret\.env\.example\)/u)
})

void test("the tracked .config.example/secret.env.example names every key secretKeys lists, each empty with a comment above it", () => {
    // this checkout's root: dist/core/config/ of cli/ is four folders below it
    const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..")
    const example = join(root, ".config.example", "secret.env.example")
    assert.ok(existsSync(example), `${example} is tracked`)
    assert.equal(existsSync(join(root, "secret.env.example")), false, "the example lives only in .config.example/")
    const lines = readFileSync(example, "utf8").split(/\r?\n/u)
    for (const key of loadPolicy().security.secretKeys) {
        const at = lines.findIndex((line) => line.startsWith(`${key}=`))
        assert.notEqual(at, -1, `${key} has an entry`)
        assert.equal(lines[at], `${key}=`, `${key} carries no value`)
        assert.ok(lines[at - 1]?.startsWith("#"), `${key} has a comment saying what it is and where to get it`)
    }
})

void test("the tracked .config.example/settings.example.yaml is a settings.yaml this CLI reads", (t) => {
    const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..")
    const config = isolatedHostFixture("starci-settings-example-")
    const saved = { config: process.env.STARCI_CONFIG_DIR, local: process.env.STARCI_LOCAL_ROOT }
    t.after(() => {
        if (saved.config === undefined) delete process.env.STARCI_CONFIG_DIR
        else process.env.STARCI_CONFIG_DIR = saved.config
        if (saved.local !== undefined) process.env.STARCI_LOCAL_ROOT = saved.local
        rmSync(config, { recursive: true, force: true })
    })
    delete process.env.STARCI_LOCAL_ROOT
    process.env.STARCI_CONFIG_DIR = config
    cpSync(join(root, ".config.example", "settings.example.yaml"), join(config, "settings.yaml"))
    const read = readMachines()
    assert.equal(read.exists, true)
    assert.deepEqual(Object.keys(read.doc.machines), ["box-1"])
    assert.doesNotMatch(readFileSync(join(config, "settings.yaml"), "utf8"), /AGE-SECRET-KEY|PRIVATE KEY/u, "no secret in the settings example")
})
