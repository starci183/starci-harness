// A registry's backups: a namespace declares the repository its encrypted database dumps are copied to. The robot of that repository reads and
// creates and nothing else, the namespace's own robots do not reach it, retention names it alone, an account the registry already knows keeps its
// password line, and a registry without backups: renders byte for byte as before.
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"
import type { Images, ProviderContext } from "./model.js"
import type { Observed } from "./probe.js"
import { registryAddon, registryStack, zotConfig } from "./providers/docker.js"
import { HostConfigError, parseHostConfig, registryAccounts } from "./schema.js"
import type { Addon } from "./schema.js"

const here = dirname(fileURLToPath(import.meta.url))
const fixtureText = readFileSync(join(here, "..", "..", "..", "src", "core", "host-config", "fixtures", "box-1.yaml"), "utf8")
const NAMESPACES = "    namespaces: [shop]\n"
const BACKUPS = "    backups: [{ namespace: shop, keepDays: 14, keepLast: 14 }]\n"
const withBackups = (backups = BACKUPS, namespaces = NAMESPACES): string => {
    assert.ok(fixtureText.includes(NAMESPACES))
    return fixtureText.replace(NAMESPACES, `${namespaces}${backups}`)
}
const parsed = (text: string) => parseHostConfig(text, "box-1.yaml")
const registryOf = (text: string): Addon => {
    const found = parsed(text).addons.find((addon) => addon.name === "registry")
    assert.ok(found !== undefined)
    return found
}
const refusedWith = (text: string, code: string, at: string): void => {
    assert.throws(
        () => parsed(text),
        (error: unknown) => error instanceof HostConfigError && error.problems.some((problem) => problem.code === code && problem.at === at),
        `refused with ${code} at ${at}`,
    )
}
const image = (name: string): string => `example.org/${name}:1@sha256:${"a".repeat(64)}`
const images: Images = { socat: image("socat"), zot: image("zot"), runner: image("runner"), buildkit: image("buildkit"), htpasswd: image("htpasswd"), alloy: image("alloy"), nodeExporter: image("node"), cadvisor: image("cadvisor") }
const observed: Observed = {
    login: "ops",
    swarm: "active",
    dockerVersion: "29.0.0",
    stacks: [],
    services: [],
    secrets: [],
    configs: [],
    networks: [],
    stats: {},
    vms: [],
    bridges: {},
    firewall: { readable: true, rules: [], unitEnabled: "enabled" },
    daemons: [],
    k3s: [],
    paths: {},
    memory: { totalMib: 65536, availableMib: 60000 },
}
const context = (text: string): ProviderContext => ({ config: parsed(text), observed, images })

interface Zot {
    readonly storage: { readonly retention?: { readonly policies: readonly { readonly repositories: readonly string[]; readonly keepTags: readonly unknown[] }[] } }
    readonly http: { readonly accessControl: { readonly repositories: Record<string, { readonly policies: readonly { readonly users: readonly string[]; readonly actions: readonly string[] }[]; readonly defaultPolicy: readonly string[] }> } }
}
const zotOf = (text: string): Zot => JSON.parse(zotConfig(registryOf(text))) as Zot

void test("the backups' robot reads and creates its one repository; no other robot has a grant on it", () => {
    const { repositories } = zotOf(withBackups()).http.accessControl
    assert.deepEqual(repositories["shop/db-backup"], {
        policies: [
            { users: ["ci"], actions: ["read", "create", "update", "delete"] },
            { users: ["shop-backup"], actions: ["read", "create"] },
            { users: ["shop-backup-read"], actions: ["read"] },
        ],
        defaultPolicy: [],
    })
    const elsewhere = Object.entries(repositories).filter(([pattern]) => pattern !== "shop/db-backup")
    assert.ok(elsewhere.every(([, rule]) => rule.policies.every((policy) => !policy.users.some((user) => user.startsWith("shop-backup")))))
    assert.deepEqual(registryAccounts(registryOf(withBackups())), ["ci", "deploy", "shop-push", "shop-pull", "shop-backup", "shop-backup-read"])
})

void test("retention names the backup repositories and no other, by days and by a count that outlives a stopped dump", () => {
    const { storage } = zotOf(withBackups("    backups: [{ namespace: shop, repository: nightly, keepDays: 14, keepLast: 7 }]\n"))
    assert.deepEqual(storage.retention, {
        policies: [{ repositories: ["shop/nightly"], deleteReferrers: true, deleteUntagged: true, keepTags: [{ patterns: [".*"], pushedWithin: "336h", mostRecentlyPushedCount: 7 }] }],
    })
})

void test("every rule and setting a registry had stays as it was; one without backups holds no retention", () => {
    const before = zotOf(fixtureText)
    const after = zotOf(withBackups())
    assert.equal(before.storage.retention, undefined)
    const { "shop/db-backup": own, ...rest } = after.http.accessControl.repositories
    assert.ok(own !== undefined)
    assert.deepEqual(rest, before.http.accessControl.repositories)
    const { retention, ...storage } = after.storage
    assert.ok(retention !== undefined)
    assert.deepEqual({ ...after, storage, http: { ...after.http, accessControl: { repositories: rest } } }, before)
    assert.notEqual(registryStack(registryOf(withBackups()), context(withBackups())).render, registryStack(registryOf(fixtureText), context(fixtureText)).render)
})

void test("a backup of an unknown namespace, a second one of the same, and an account under the robot's name are refused", () => {
    refusedWith(withBackups("    backups: [{ namespace: other, keepDays: 14, keepLast: 14 }]\n"), "HOST_ADDON_REF_UNKNOWN", "addons.registry.backups.0")
    refusedWith(withBackups("    backups: [{ namespace: shop, keepDays: 14, keepLast: 14 }, { namespace: shop, repository: more, keepDays: 1, keepLast: 1 }]\n"), "HOST_CONFIG_INVALID", "addons.registry.backups.1")
    refusedWith(withBackups().replace("accounts: [ci, deploy]", "accounts: [ci, shop-backup]"), "HOST_CONFIG_INVALID", "addons.registry.accounts")
    refusedWith(withBackups().replace("accounts: [ci, deploy]", "accounts: [ci, shop-backup-read]"), "HOST_CONFIG_INVALID", "addons.registry.accounts")
})

void test("the plan says what is kept, and the accounts step keeps the line of an account the registry knows", (t) => {
    const change = registryAddon.plan(registryOf(withBackups()), context(withBackups()))
    assert.ok(change.detail.some((line) => line.includes("backups shop/db-backup") && line.includes("14 days")))
    const step = change.steps.find((entry) => entry.id === "addon.registry.accounts")
    assert.ok(step !== undefined)
    const lines = step.script.split("\n").filter((line) => line.startsWith("grep -m1 "))
    assert.equal(lines.length, 6)
    // A password is made only for an account that has neither a file nor a line.
    assert.match(step.script, /^\[ -s '\/srv\/registry\.accounts\/shop-backup' \] \|\| grep -q '\^shop-backup:' '\/srv\/registry\.accounts\/htpasswd' 2>\/dev\/null \|\| openssl rand /m)
    const bash = process.platform === "win32" ? "C:/Program Files/Git/bin/bash.exe" : "/bin/bash"
    if (!existsSync(bash)) {
        t.skip("no bash here")
        return
    }
    const dir = mkdtempSync(join(tmpdir(), "registry-accounts-"))
    try {
        writeFileSync(join(dir, "htpasswd"), "ci:old-ci\nshop-push:old-push\nshop-pushy:other\n")
        const script = ["set -euo pipefail", "docker() { cat >/dev/null; echo made:new; }", ...lines.map((line) => line.replaceAll("/srv/registry.accounts/", "./").replace(/< '\.\/[a-z-]+'/, "< /dev/null"))].join("\n")
        const run = spawnSync(bash, ["-c", script], { cwd: dir, encoding: "utf8" })
        assert.equal(run.status, 0, run.stderr)
        // Known accounts keep their line; the four the file does not hold are made.
        assert.equal(readFileSync(join(dir, "htpasswd.new"), "utf8"), "ci:old-ci\nmade:new\nshop-push:old-push\nmade:new\nmade:new\nmade:new\n")
    } finally {
        rmSync(dir, { recursive: true, force: true })
    }
})
