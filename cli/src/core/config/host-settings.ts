import { Refusal } from "../../shared/errors.js"
import { readMachines } from "../services/machines.js"
import type { HostSettingsBlock, MachinesRead } from "../services/machines.js"

/** The settings of this host as a machine, as read now. */
export interface HostSettings {
    readonly resources?: HostSettingsBlock["resources"]
    /** settings.yaml `host.diskFloorMb`, when the host sets one. */
    readonly diskFloorMb?: number
    /** settings.yaml `host.diskWarnMb`, when the host sets one. */
    readonly diskWarnMb?: number
    /** Where they were read: settings.yaml, or why none was found. */
    readonly source: string
}

/**
 * The `host` block of this machine's settings.yaml (core/services/machines.ts), read fresh at every call and never cached, so a value the owner changes reaches a
 * command that is already waiting. A host whose settings.yaml cannot be found (no harness home above the working folder, a CI runner) reads as every
 * default, saying so in `source`; a damaged settings.yaml is refused (MACHINES_INVALID) as every machines verb refuses it.
 */
export const readHostSettings = (read: () => MachinesRead = () => readMachines()): HostSettings => {
    let found: MachinesRead
    try {
        found = read()
    } catch (error) {
        if (error instanceof Refusal && error.code === "HOST_STATE_NOT_FOUND") return { source: `no settings.yaml (${error.message})` }
        throw error
    }
    const floor = found.doc.host?.diskFloorMb
    const warn = found.doc.host?.diskWarnMb
    return { resources: found.doc.host?.resources, ...(floor === undefined ? {} : { diskFloorMb: floor }), ...(warn === undefined ? {} : { diskWarnMb: warn }), source: found.file }
}
