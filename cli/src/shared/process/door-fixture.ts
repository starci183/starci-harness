import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { parentKey } from "../allocation.js"
import { captureCommand } from "../exec.js"
import type { DoorHost } from "./door.js"
import { ledgerHost } from "./host.js"
import { ledgerOn } from "./ledger.js"
import { runLogOn } from "./log.js"
import { turnsOf } from "./turns.js"
import { workMeter } from "./work.js"

/**
 * A host store of the spec's own in a temporary folder, and no trace of the run, its heap flags or the CI job the spec itself may be under. Nor does its npm look
 * for a newer npm, which it does over the network as soon as no CI job is named.
 */
export const ownStore = (prefix: string): { readonly dir: string; readonly remove: () => void } => {
    const dir = mkdtempSync(join(tmpdir(), prefix))
    process.env.STARCI_LOCAL_ROOT = dir
    Reflect.deleteProperty(process.env, parentKey)
    delete process.env.CI
    delete process.env.NODE_OPTIONS
    process.env.npm_config_update_notifier = "false"
    return { dir, remove: () => { rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }) } }
}

/** The door on the spec's own store, with some of its seams replaced. */
export const doorOn = (over: Partial<DoorHost> = {}): DoorHost => {
    const host = ledgerHost()
    return { ledger: ledgerOn(host), log: (id, kind) => runLogOn({ runtimeDir: host.runtimeDir, silent: true }, id, kind), takeTurn: turnsOf(4), capture: captureCommand, meter: workMeter, tidy: () => Promise.resolve(), ...over }
}
