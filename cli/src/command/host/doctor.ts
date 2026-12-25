import { LOCAL } from "../../shared/config/machines.js"
import { probeTool, runNpm } from "../../shared/exec.js"
import type { VerbResult } from "../../shared/verb.js"
import { defineVerb } from "../../shared/verb.js"
import { machineDoctor } from "../../shared/services/machine.js"
import type { DoctorCall, MachineDoctor } from "../../shared/services/machine.js"

/** What each tool of this computer printed for its version; undefined where it did not run. */
export type ToolVersions = Readonly<Record<"node" | "git" | "npm" | "gh", string | undefined>>

const NODE_MAJOR = 24

/** Judges the tools a command needs: Node 24 or newer, git and npm; gh may be missing. Pure. */
export const toolCalls = ({ node, git, npm, gh }: ToolVersions): DoctorCall[] => {
    const newEnough = Number(node?.split(".")[0]) >= NODE_MAJOR
    return [
        { id: "tool.node", ok: newEnough, evidence: newEnough ? (node ?? "") : `needs ${String(NODE_MAJOR)} or newer, found ${node ?? "none"}` },
        ...Object.entries({ git, npm }).map(([name, version]) => ({ id: `tool.${name}`, ok: version !== undefined, evidence: version ?? "missing" })),
        { id: "tool.gh", ok: gh === undefined ? null : true, evidence: gh ?? "missing; only GitHub work needs it" },
    ]
}

const firstLine = (text: string | undefined): string | undefined => text?.split("\n")[0]?.trim()

const readTools = async (cwd: string): Promise<ToolVersions> => ({
    node: process.versions.node,
    git: firstLine(await probeTool("git", ["--version"], cwd)),
    npm: firstLine(await runNpm(["--version"], cwd).then((output) => output.stdout, () => undefined)),
    gh: firstLine(await probeTool("gh", ["--version"], cwd)),
})

const describeMachineDoctor = (doctor: MachineDoctor): string => {
    const calls = doctor.calls.map((call) => `  ${call.ok === null ? "skip" : call.ok ? "ok  " : "RED "} ${call.id}: ${call.evidence}`)
    const parity = Object.entries(doctor.parity).map(([id, entry]) => `  parity ${id}: ${entry.verdict}${entry.code === null ? "" : ` (${entry.code})`}: ${entry.detail}`)
    const findings = doctor.findings.map((finding) => `  finding ${finding}`)
    return [`host doctor ${doctor.machine}: ${doctor.red ? "red" : "green"}`, ...calls, ...parity, ...findings].join("\n")
}

/** `starci host doctor [--host <name>]`: judges the tools of this computer (local) and reads a machine's role services with one real call per service, reports config and image drift as read-only findings, and checks embedding vector parity across machines. */
export const hostDoctorVerb = defineVerb({
    path: ["host", "doctor"],
    summary: "judge the tools of this computer (Node, git, npm; for local) and read a machine's role services with one real call per service, report config and image drift as read-only findings, and check embedding vector parity across machines",
    effect: "read",
    judges: true,
    roles: ["owner"],
    schema: "starci/host-doctor",
    flags: {
        host: { kind: "string", summary: "a machine of settings.yaml (default: local): one real call per service its roles turn on, config and image drift as read-only findings, and embedding vector parity across machines" },
    },
    run: async (context, flags): Promise<VerbResult<MachineDoctor>> => {
        const name = flags.host ?? LOCAL
        const tools = name === LOCAL ? toolCalls(await readTools(context.cwd)) : []
        const services = await machineDoctor(name, context.cwd)
        const doctor = { ...services, calls: [...tools, ...services.calls], red: services.red || tools.some((call) => call.ok === false) }
        return { data: doctor, message: describeMachineDoctor(doctor), ...(doctor.red ? { exitCode: 1 } : {}) }
    },
})
