// How a server's login is resolved (vps/fleet.ts loginOf, contexts/machine/vps/login.yaml), without a server or sops: a
// settings.yaml machine with a key file logs in with it; an inventory server with its sealed login; a settings.yaml machine with no key file
// is refused VPS_LOGIN_MISSING naming what is absent and how to give it a login, never by a sealed key its file was never meant to hold.
import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"
import { registerMachine } from "../services/machine-settings.js"
import { loginOf } from "./fleet.js"
import { loadServer, loadVpsPolicy } from "./policy.js"
import type { SealedStore } from "./sealed.js"

const infraDir = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "infra")
const policy = loadVpsPolicy(infraDir)

/** A sealed store over plain maps: what each file would open to. A file it does not hold is refused as the real store refuses it. */
const storeOf = (files: Readonly<Record<string, Readonly<Record<string, string>>>>): SealedStore & { readonly opened: string[] } => {
    const opened: string[] = []
    return {
        opened,
        open: (file) => {
            opened.push(file)
            const found = files[file]
            if (found === undefined) throw Object.assign(new Error(`${file} does not exist`), { code: "VPS_SEALED_MISSING" })
            return found
        },
        write: () => undefined,
    }
}

/** A temp state base (settings.yaml) and a temp inventory folder; STARCI_LOCAL_ROOT is restored after. */
const withState = (t: { after: (fn: () => void) => void }): { readonly state: string; readonly inventory: string } => {
    const saved = process.env.STARCI_LOCAL_ROOT
    const state = mkdtempSync(join(tmpdir(), "starci-login-"))
    const inventory = join(state, ".config", "vps", "servers")
    mkdirSync(inventory, { recursive: true })
    process.env.STARCI_LOCAL_ROOT = state
    t.after(() => {
        if (saved === undefined) delete process.env.STARCI_LOCAL_ROOT
        else process.env.STARCI_LOCAL_ROOT = saved
        rmSync(state, { recursive: true, force: true })
    })
    return { state, inventory }
}

const example = readFileSync(join(infraDir, "..", ".config.example", "vps", "server.example.yaml"), "utf8")

void test("a settings.yaml machine with a key file logs in with it as its user, the host key from the user's known_hosts; nothing sealed is opened", (t) => {
    const { state, inventory } = withState(t)
    const key = join(state, "id_test")
    writeFileSync(key, "KEY-FILE-CONTENT")
    registerMachine({ name: "box-1", host: "203.0.113.7", user: "root", port: "9999", "ssh-key": key, roles: "monitor,ci" }, infraDir)
    const server = loadServer(policy, "box-1", inventory)
    assert.equal(server.loginGap, undefined)
    const store = storeOf({})
    assert.deepEqual(loginOf(server, store, undefined, () => "PINNED"), { user: "root", privateKey: "KEY-FILE-CONTENT", knownHosts: "PINNED" })
    assert.equal(loginOf(server, store, "starci-ops", () => "PINNED").user, "starci-ops", "bootstrap's check logs in as another user with the same key")
    assert.deepEqual(store.opened, [])
    rmSync(key)
    assert.throws(() => loginOf(server, store, undefined, () => "PINNED"), { code: "VPS_SSH_KEY" })
})

void test("an imported machine whose inventory files are not in the inventory folder, with no key file, is refused VPS_LOGIN_MISSING with the two ways out", (t) => {
    const { state, inventory } = withState(t)
    // Imported from an inventory file kept elsewhere: settings.yaml takes its address, user and port, and the sealed login stays beside that file.
    const elsewhere = join(state, "sv-x.yaml")
    writeFileSync(elsewhere, example.replace("id: example", "id: sv-x").replace("sshPort: 22", "sshPort: 9999\nuser: root"))
    registerMachine({ name: "sv-x", import: elsewhere, roles: "monitor,ci" }, infraDir)
    const server = loadServer(policy, "sv-x", inventory)
    assert.equal(server.login, undefined)
    assert.match(server.loginGap ?? "", /settings\.yaml gives sv-x no sshKey; it was imported from the managed server sv-x, whose inventory files \(sv-x\.yaml and sv-x\.enc\.yaml/)
    // Its own sealed file holds only what was generated for it (a stack's passwords), as after a first `vps up --execute`.
    const store = storeOf({ [server.sealedFile]: { monitorGrafanaAdminPassword: "generated" } })
    mkdirSync(dirname(server.sealedFile), { recursive: true })
    writeFileSync(server.sealedFile, "sealed")
    const refusal = (): unknown => {
        try {
            loginOf(server, store, undefined, () => "PINNED")
        } catch (caught: unknown) {
            return caught
        }
        return undefined
    }
    const caught = refusal() as { code?: string; message?: string }
    assert.equal(caught.code, "VPS_LOGIN_MISSING", "never VPS_SEALED_KEY_MISSING: the file was never meant to hold a login")
    assert.match(caught.message ?? "", /starci host config set settings\.machines\.sv-x\.sshKey <path>/)
    assert.match(caught.message ?? "", /put those inventory files back into \.config\/vps\/servers\/ \(or set STARCI_CONFIG_DIR/)
    assert.doesNotMatch(caught.message ?? "", /generated/, "no sealed value is ever in a refusal")
    // No sealed file at all is the same refusal, not VPS_SEALED_MISSING.
    rmSync(server.sealedFile)
    assert.throws(() => loginOf(server, storeOf({}), undefined, () => "PINNED"), { code: "VPS_LOGIN_MISSING" })
    // A login sealed into its own file serves it.
    writeFileSync(server.sealedFile, "sealed")
    assert.deepEqual(loginOf(server, storeOf({ [server.sealedFile]: { VPS_USER: "root", privateKey: "K", knownHosts: "H" } })), { user: "root", privateKey: "K", knownHosts: "H" })
    // With the inventory files in the inventory folder the machine is that server, and its sealed login is the inventory's.
    writeFileSync(join(inventory, "sv-x.yaml"), readFileSync(elsewhere, "utf8"))
    const restored = loadServer(policy, "sv-x", inventory)
    assert.equal(restored.loginGap, undefined)
    assert.equal(restored.sealedFile, join(inventory, "sv-x.enc.yaml"))
    assert.deepEqual(loginOf(restored, storeOf({ [restored.sealedFile]: { VPS_USER: "starci-ops", privateKey: "K2", knownHosts: "H2" } })), { user: "starci-ops", privateKey: "K2", knownHosts: "H2" })
    // An inventory server whose sealed file lacks a key is still refused by that key's name.
    assert.throws(() => loginOf(restored, storeOf({ [restored.sealedFile]: { VPS_USER: "starci-ops" } })), { code: "VPS_SEALED_KEY_MISSING" })
})
