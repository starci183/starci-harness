import type { VerbResult } from "../../shared/verb.js"
import { defineVerb } from "../../shared/verb.js"
import { machineDoctor } from "./machine.js"
import type { MachineDoctor } from "./machine.js"

const describeMachineDoctor = (doctor: MachineDoctor): string => {
    const calls = doctor.calls.map((call) => `  ${call.ok === null ? "skip" : call.ok ? "ok  " : "RED "} ${call.id}: ${call.evidence}`)
    const parity = Object.entries(doctor.parity).map(([id, entry]) => `  parity ${id}: ${entry.verdict}${entry.code === null ? "" : ` (${entry.code})`}: ${entry.detail}`)
    const findings = doctor.findings.map((finding) => `  finding ${finding}`)
    return [`host doctor ${doctor.machine}: ${doctor.red ? "red" : "green"}`, ...calls, ...parity, ...findings].join("\n")
}

/** `starci host doctor [--host <name>]`: reads a machine's role services with one real call per service, reports config and image drift as read-only findings, and checks embedding vector parity across machines. */
export const hostDoctorVerb = defineVerb({
    path: ["host", "doctor"],
    summary: "read a machine's role services with one real call per service, report config and image drift as read-only findings, and check embedding vector parity across machines",
    effect: "read",
    judges: true,
    roles: ["owner"],
    schema: "starci/host-doctor",
    flags: {
        host: { kind: "string", summary: "a machine of settings.yaml (default: local): one real call per service its roles turn on, config and image drift as read-only findings, and embedding vector parity across machines" },
    },
    run: async (context, flags): Promise<VerbResult<MachineDoctor>> => {
        const doctor = await machineDoctor(flags.host ?? "local", context.cwd)
        return { data: doctor, message: describeMachineDoctor(doctor), ...(doctor.red ? { exitCode: 1 } : {}) }
    },
})
