import { execFile } from "node:child_process"
import { randomBytes } from "node:crypto"
import { setTimeout as sleep } from "node:timers/promises"
import { promisify } from "node:util"

const run = promisify(execFile)

const LABEL = "starci-monitor-proof"

/** Runs docker and answers what it printed. */
export const docker = async (...args: readonly string[]): Promise<string> => (await run("docker", [...args], { maxBuffer: 256 * 1024 * 1024 })).stdout.trim()

const isRunning = (pid: number): boolean => {
    try {
        process.kill(pid, 0)
        return true
    } catch {
        return false
    }
}

const owned = async (kind: "ps" | "network"): Promise<readonly { readonly id: string; readonly pid: number }[]> => {
    const list = kind === "ps" ? ["ps", "--all"] : ["network", "ls"]
    const text = await docker(...list, "--filter", `label=${LABEL}`, "--format", `{{.ID}} {{.Label "${LABEL}"}}`)
    return text.split("\n").filter((line) => line !== "").map((line) => ({ id: line.split(" ")[0] ?? "", pid: Number(line.split(" ")[1]) }))
}

/** Removes what proofs left whose process is gone, and what this one started. Nothing without the label is touched. */
export const sweep = async (ofPid?: number): Promise<void> => {
    for (const { id, pid } of await owned("ps")) if (pid === ofPid || !isRunning(pid)) await docker("rm", "--force", "--volumes", id)
    for (const { id, pid } of await owned("network")) if (pid === ofPid || !isRunning(pid)) await docker("network", "rm", id)
}

/** Waits until `ask` answers true, and says what it waited for when it does not. */
export const until = async (what: string, ask: () => Promise<boolean> | boolean, withinMs = 60_000): Promise<void> => {
    const deadline = Date.now() + withinMs
    while (!(await Promise.resolve(ask()))) {
        if (Date.now() > deadline) throw new Error(`waited ${String(withinMs)} ms for: ${what}`)
        await sleep(250)
    }
}

/** A network of the proof. */
export const network = async (): Promise<string> => {
    const name = `monitor-proof-${randomBytes(4).toString("hex")}`
    await docker("network", "create", "--label", `${LABEL}=${String(process.pid)}`, name)
    return name
}

/** What a container of the proof is started with. */
export interface ContainerInput {
    readonly image: string
    readonly network: string
    readonly alias: string
    readonly env?: Readonly<Record<string, string>>
    readonly flags?: readonly string[]
    readonly command?: readonly string[]
    /** The port that is published on this machine only. */
    readonly port?: number
}

const flagsOf = ({ network: net, alias, env = {}, flags = [] }: ContainerInput): readonly string[] => [
    "--label", `${LABEL}=${String(process.pid)}`, "--network", net, "--network-alias", alias, ...Object.entries(env).flatMap(([name, value]) => ["--env", `${name}=${value}`]), ...flags,
]

/** Starts a container and answers its id and its port on this machine. */
export const start = async (input: ContainerInput): Promise<{ readonly id: string; readonly port: number }> => {
    const publish = input.port === undefined ? [] : ["--publish", `127.0.0.1::${String(input.port)}`]
    const id = await docker("run", "--detach", ...flagsOf(input), ...publish, input.image, ...(input.command ?? []))
    if (input.port === undefined) return { id, port: 0 }
    const inner = String(input.port)
    const portOf = (): Promise<string> => docker("port", id, inner).catch(() => "")
    // a busy docker names the port a moment after the start; a container that ended never does, and says why in its log
    const published = async (): Promise<boolean> => (await portOf()) !== ""
    await until(`the port of ${input.image}`, published, 15_000).catch(async (cause: unknown) => {
        const { stdout, stderr } = await run("docker", ["logs", "--tail", "20", id])
        throw new Error(`${input.alias} has no port: ${stdout}${stderr}`, { cause })
    })
    return { id, port: Number((await portOf()).split("\n")[0]?.split(":").at(-1)) }
}

/** Runs a container to its end. */
export const runOnce = async (input: ContainerInput): Promise<string> => docker("run", "--rm", ...flagsOf(input), input.image, ...(input.command ?? []))
