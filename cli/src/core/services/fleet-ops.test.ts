// The infra/ folder of the fleet (vps/policy.yaml, roles.yaml, monitor/ci/services folders): STARCI_INFRA_DIR, else the harness home of the
// working folder, never the copy a published CLI carries beside itself. Fixture folders only. Built with the CLI, run by `npm test`.
import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { locateFleetInfra } from "../infra/policy.js"

/** A checkout's infra/ folder as locateFleetInfra accepts it (roles.yaml and vps/policy.yaml); `ops/checks.yaml` marks its checkout. */
const infraAt = (dir: string): string => {
    mkdirSync(join(dir, "infra", "vps"), { recursive: true })
    mkdirSync(join(dir, "ops"), { recursive: true })
    writeFileSync(join(dir, "ops", "checks.yaml"), "schema: fixture\n")
    writeFileSync(join(dir, "infra", "roles.yaml"), "schema: fixture\n")
    writeFileSync(join(dir, "infra", "vps", "policy.yaml"), "schema: fixture\n")
    return join(dir, "infra")
}

void test("the fleet's infra/ is STARCI_INFRA_DIR, else the harness home of the working folder, never a published copy", (t) => {
    const root = mkdtempSync(join(tmpdir(), "starci-fleet-infra-"))
    const saved = process.env.STARCI_INFRA_DIR
    t.after(() => {
        if (saved === undefined) delete process.env.STARCI_INFRA_DIR
        else process.env.STARCI_INFRA_DIR = saved
        rmSync(root, { recursive: true, force: true })
    })
    delete process.env.STARCI_INFRA_DIR
    const home = join(root, ".claude")
    mkdirSync(join(home, "cli"), { recursive: true })
    mkdirSync(join(home, "policy"), { recursive: true })
    writeFileSync(join(home, "policy", "quality.yaml"), "schema: fixture\n")
    const homeInfra = infraAt(home)
    const published = infraAt(join(root, "app", "node_modules", "starci-harness"))
    assert.equal(locateFleetInfra(join(root, "app")), homeInfra, "below a folder whose .claude is a checkout, its infra/")
    assert.notEqual(locateFleetInfra(join(root, "app", "node_modules", "starci-harness")), published, "a published copy is never the fleet")
    const declared = infraAt(join(root, "declared"))
    process.env.STARCI_INFRA_DIR = declared
    assert.equal(locateFleetInfra(join(root, "app")), declared, "STARCI_INFRA_DIR wins")
})
