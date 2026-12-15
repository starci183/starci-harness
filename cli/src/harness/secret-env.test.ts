// The age identity an app's sealed members open with, found by a CLI the app installs: the installed copy carries no secret.env,
// so the harness home above the app (the nearest ancestor `.claude` that is a harness checkout) is looked in next. The key is a
// fixture written by this test; no real secret.env is read. Built with the CLI, run by `npm test`.
import assert from "node:assert/strict"
import { cpSync, mkdirSync, rmSync, writeFileSync } from "node:fs"
import { isolatedHostFixture } from "./isolated-host-fixture.js"
import { join } from "node:path"
import test from "node:test"
import { locatePolicy } from "./policy.js"
import { harnessHomeOf, hostAgeIdentity, lookupSecret, mainCheckoutOf, secretEnvFiles } from "./secret-env.js"

const FIXTURE_KEY = `AGE-SECRET-KEY-1${"Q".repeat(58)}`
const OWN_KEY = `AGE-SECRET-KEY-1${"P".repeat(58)}`

/** A host with a harness home at `<root>/.claude` and an app below it whose installed CLI points STARCI_POLICY_DIR at its own policy/. */
const host = (t: { after: (fn: () => void) => void }): { readonly root: string; readonly home: string; readonly installed: string; readonly app: string } => {
    const policy = locatePolicy()
    const root = isolatedHostFixture("starci-age-home-")
    const home = join(root, ".claude")
    mkdirSync(join(home, "cli"), { recursive: true })
    mkdirSync(join(home, "ops"), { recursive: true })
    writeFileSync(join(home, "ops", "checks.yaml"), "schema: fixture\n")
    cpSync(policy, join(home, "policy"), { recursive: true })
    const app = join(root, "lanes", "app")
    const installed = join(app, "node_modules", "starci-harness")
    cpSync(policy, join(installed, "policy"), { recursive: true })
    const saved = { policy: process.env.STARCI_POLICY_DIR, age: process.env.SOPS_AGE_KEY }
    process.env.STARCI_POLICY_DIR = join(installed, "policy")
    delete process.env.SOPS_AGE_KEY
    t.after(() => {
        if (saved.policy === undefined) delete process.env.STARCI_POLICY_DIR
        else process.env.STARCI_POLICY_DIR = saved.policy
        if (saved.age !== undefined) process.env.SOPS_AGE_KEY = saved.age
        rmSync(root, { recursive: true, force: true })
    })
    return { root, home, installed, app }
}

void test("an app's installed CLI looks for the age identity in its own secret.env, then the harness home's", (t) => {
    const { home, installed, app } = host(t)
    assert.equal(harnessHomeOf(app), home)
    assert.deepEqual(secretEnvFiles(app), [join(installed, "secret.env"), join(home, "secret.env")])
    writeFileSync(join(home, "secret.env"), `# host secrets\nSOPS_AGE_KEY=${FIXTURE_KEY}\n`)
    const identity = hostAgeIdentity(app)
    assert.equal(identity.label, `${join(installed, "secret.env")}, then ${join(home, "secret.env")}`)
    assert.ok(identity.read() === FIXTURE_KEY, "the harness home's SOPS_AGE_KEY is the identity")
    assert.equal(identity.label, join(home, "secret.env"))
    assert.ok(!identity.label.includes("AGE-SECRET-KEY"), "no label carries the key")
})

void test("the CLI's own secret.env wins over the harness home's, and the environment over both", (t) => {
    const { home, installed, app } = host(t)
    writeFileSync(join(home, "secret.env"), `SOPS_AGE_KEY=${FIXTURE_KEY}\n`)
    writeFileSync(join(installed, "secret.env"), `SOPS_AGE_KEY=${OWN_KEY}\n`)
    const own = hostAgeIdentity(app)
    assert.ok(own.read() === OWN_KEY)
    assert.equal(own.label, join(installed, "secret.env"))
    process.env.SOPS_AGE_KEY = FIXTURE_KEY
    const fromEnv = hostAgeIdentity(app)
    assert.ok(fromEnv.read() === FIXTURE_KEY)
    assert.equal(fromEnv.label, "the environment")
    delete process.env.SOPS_AGE_KEY
})

void test("with no harness home and no secret.env the host reads nothing, and a home equal to the CLI's own is listed once", (t) => {
    const { root, home, installed } = host(t)
    const outside = join(root, "elsewhere")
    mkdirSync(outside)
    rmSync(home, { recursive: true, force: true })
    const nothing = hostAgeIdentity(outside)
    assert.deepEqual(secretEnvFiles(outside), [join(installed, "secret.env")])
    assert.ok(nothing.read() === undefined, "An isolated checkout must not return an identity")
    assert.equal(nothing.label, join(installed, "secret.env"))
    // a CLI run from the harness checkout itself: its own secret.env is the home's
    process.env.STARCI_POLICY_DIR = join(installed, "policy")
    mkdirSync(join(installed, "cli"), { recursive: true })
    mkdirSync(join(installed, "ops"), { recursive: true })
    writeFileSync(join(installed, "ops", "checks.yaml"), "schema: fixture\n")
    assert.deepEqual(secretEnvFiles(installed), [join(installed, "secret.env")])
})

void test("a lane-built CLI in a linked worktree finds the owner's secret.env in the main checkout of its repository, wherever it runs", (t) => {
    const { root, home, installed } = host(t)
    rmSync(home, { recursive: true, force: true })
    const main = join(root, "main")
    mkdirSync(join(main, "cli"), { recursive: true })
    mkdirSync(join(main, "ops"), { recursive: true })
    writeFileSync(join(main, "ops", "checks.yaml"), "schema: fixture\n")
    cpSync(locatePolicy(), join(main, "policy"), { recursive: true })
    // the files git keeps for a linked worktree: <main>/.git/worktrees/lane/commondir and <lane>/.git
    const admin = join(main, ".git", "worktrees", "lane")
    mkdirSync(admin, { recursive: true })
    writeFileSync(join(admin, "commondir"), "../..\n")
    const lane = join(root, "lanes", "lane")
    cpSync(locatePolicy(), join(lane, "policy"), { recursive: true })
    writeFileSync(join(lane, ".git"), `gitdir: ${admin}\n`)
    process.env.STARCI_POLICY_DIR = join(lane, "policy")
    const outside = join(root, "elsewhere")
    mkdirSync(outside)
    assert.equal(mainCheckoutOf(lane), main)
    assert.equal(mainCheckoutOf(main), undefined, "a main checkout has a .git folder, not a worktree file")
    assert.equal(mainCheckoutOf(installed), undefined, "a folder outside git has none")
    assert.deepEqual(secretEnvFiles(outside), [join(lane, "secret.env"), join(main, "secret.env")])
    writeFileSync(join(main, "secret.env"), `SOPS_AGE_KEY=${FIXTURE_KEY}\n`)
    const identity = hostAgeIdentity(outside)
    assert.ok(identity.read() === FIXTURE_KEY, "the main checkout's SOPS_AGE_KEY is the identity")
    assert.equal(identity.label, join(main, "secret.env"))
    // a worktree whose main checkout is not a harness checkout adds nothing
    rmSync(join(main, "ops"), { recursive: true, force: true })
    assert.deepEqual(secretEnvFiles(outside), [join(lane, "secret.env")])
})

void test("every host secret is read like the age identity: an installed CLI run below the harness home reads the home's secret.env", (t) => {
    const { home, installed, app } = host(t)
    const saved = { cwd: process.cwd(), token: process.env.TELEGRAM_BOT_TOKEN }
    delete process.env.TELEGRAM_BOT_TOKEN
    t.after(() => {
        if (saved.token !== undefined) process.env.TELEGRAM_BOT_TOKEN = saved.token
    })
    mkdirSync(app, { recursive: true })
    process.chdir(app)
    try {
        assert.equal(lookupSecret("TELEGRAM_BOT_TOKEN"), undefined)
        writeFileSync(join(home, "secret.env"), "TELEGRAM_BOT_TOKEN=fixture-from-home\n")
        assert.deepEqual(lookupSecret("TELEGRAM_BOT_TOKEN"), { value: "fixture-from-home", source: "secret.env" })
        writeFileSync(join(installed, "secret.env"), "TELEGRAM_BOT_TOKEN=fixture-own\n")
        assert.equal(lookupSecret("TELEGRAM_BOT_TOKEN")?.value, "fixture-own", "the CLI's own secret.env wins")
    } finally {
        // back out of the fixture before its folder is removed (Windows refuses to remove the working folder)
        process.chdir(saved.cwd)
    }
})
