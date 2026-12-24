import assert from "node:assert/strict"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { readMachines } from "../../shared/config/machines.js"
import { hostConfigSetVerb } from "./config-set.js"
import type { VerbContext } from "../../shared/verb.js"
import { setMachineValue } from "../../shared/services/machine-settings.js"

/** settings.yaml with one server, in a configuration folder of its own; `use` gets the file. */
const withMachine = (use: (file: string, dir: string) => void): void => {
    const dir = mkdtempSync(join(tmpdir(), "starci-machine-value-"))
    const saved = process.env.STARCI_CONFIG_DIR
    process.env.STARCI_CONFIG_DIR = dir
    try {
        const file = join(dir, "settings.yaml")
        writeFileSync(file, "schema: starci/machines\nmachines:\n  box-1:\n    host: 203.0.113.7\n    user: starci\n    roles: [app-host]\n", "utf8")
        use(file, dir)
    } finally {
        if (saved === undefined) delete process.env.STARCI_CONFIG_DIR
        else process.env.STARCI_CONFIG_DIR = saved
        rmSync(dir, { recursive: true, force: true })
    }
}

const box = (): ReturnType<typeof readMachines>["doc"]["machines"][string] | undefined => readMachines().doc.machines["box-1"]

void test("roles take a plain list, +role and -role, and one service on or off", () => {
    withMachine(() => {
        setMachineValue("settings.machines.box-1.roles", "+ci")
        assert.deepEqual(box()?.roles, ["app-host", "ci"])
        setMachineValue("settings.machines.box-1.roles", "-ci.jenkins")
        assert.equal(box()?.services["ci.jenkins"], false)
        setMachineValue("settings.machines.box-1.roles", "app-host,starci")
        assert.deepEqual(box()?.roles, ["app-host", "starci"])
    })
})

void test("a setting of a service is read as the type of its default, and null gives the default back", () => {
    withMachine(() => {
        setMachineValue("settings.machines.box-1.settings.ci.gh-runners.repos", "acme/shop,acme/api")
        setMachineValue("settings.machines.box-1.settings.ci.gh-runners.count", "4")
        assert.deepEqual(box()?.settings, { "ci.gh-runners": { repos: ["acme/shop", "acme/api"], count: 4 } })
        setMachineValue("settings.machines.box-1.settings.ci.gh-runners.count", "null")
        assert.deepEqual(box()?.settings, { "ci.gh-runners": { repos: ["acme/shop", "acme/api"] } })
    })
})

void test("the login changes one value at a time", () => {
    withMachine((_file, dir) => {
        const key = join(dir, "key")
        writeFileSync(key, "", "utf8")
        setMachineValue("settings.machines.box-1.host", "203.0.113.8")
        setMachineValue("settings.machines.box-1.port", "2222")
        setMachineValue("settings.machines.box-1.sshKey", key)
        assert.equal(box()?.host, "203.0.113.8")
        assert.equal(box()?.port, 2222)
        assert.ok(box()?.sshKey)
    })
})

void test("a refused value leaves settings.yaml as it was", () => {
    withMachine((file) => {
        const before = readFileSync(file, "utf8")
        const refused = (key: string, value: string, code: string): void => {
            assert.throws(() => setMachineValue(`settings.machines.${key}`, value), { code }, key)
        }
        refused("box-2.roles", "+ci", "HOST_MACHINE_UNKNOWN")
        refused("box-1.roles", "+nope", "HOST_ROLE_UNKNOWN")
        refused("box-1.roles", "-app-host", "HOST_ROLES_EMPTY")
        refused("box-1.settings.ci.gh-runners.size", "6", "HOST_SETTING_UNKNOWN")
        refused("box-1.settings.ci.gh-runners.count", "six", "HOST_SETTING_INVALID")
        refused("box-1.settings.ci.nope.count", "1", "HOST_SERVICE_UNKNOWN")
        refused("box-1.sshKey", join(tmpdir(), "no-such-key"), "HOST_SSH_KEY_MISSING")
        refused("box-1.adopted", "x", "CONFIG_KEY_UNKNOWN")
        refused("local.host", "203.0.113.9", "HOST_MACHINE_LOCAL")
        assert.equal(readFileSync(file, "utf8"), before)
    })
})

void test("a machine is the owner's to change: Debug is refused, told who may, and the file stays as it was", () => {
    withMachine((file) => {
        const before = readFileSync(file, "utf8")
        const saved = process.env.STARCI_ROLE
        const set = (role: string): unknown => {
            process.env.STARCI_ROLE = role
            return hostConfigSetVerb.run({} as VerbContext, { key: "settings.machines.box-1.host", value: "203.0.113.8" })
        }
        try {
            assert.throws(() => set("debug"), { code: "ROLE_REFUSED", message: /settings\.machines\.box-1\.host is for owner to change; STARCI_ROLE says this caller is debug/u })
            assert.equal(readFileSync(file, "utf8"), before)
            set("owner")
            assert.equal(box()?.host, "203.0.113.8")
        } finally {
            if (saved === undefined) delete process.env.STARCI_ROLE
            else process.env.STARCI_ROLE = saved
        }
    })
})
