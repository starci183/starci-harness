import { treeSample } from "../peak-rss.js"
import { listProcesses } from "../process-table.js"
import type { HostProcess } from "../process-table.js"
import { waited } from "../output.js"

/**
 * The booking of a server that runs under a heavy slot (`slot run shoot -- npx next dev`): a server does not end, so the estimate it was admitted with
 * would be held for as long as it runs, however little it takes. Once it is up it books what its process tree takes now, with a margin, read again and
 * again: less when it is idle, more when it grows. The same reading says when it last did any work, so `host load` can name a server nobody uses.
 */

/** How a server is followed (`server` of .config/heavy.yaml). */
export interface ServerRules {
    /** How long after its start a server counts as up; until then it keeps its estimate. */
    readonly upSeconds: number
    /** How often it is measured then. */
    readonly measureSeconds: number
    /** The margin over the measured tree. */
    readonly margin: number
    /** How long without work before `host load` calls it idle. */
    readonly idleMinutes: number
    /** Under this CPU use, in percent of one core over one measurement, it did no work: file watchers and timers never stop. */
    readonly idleCpuPercent: number
}

/** The tools whose command serves until it is stopped, with the words after them that say so; `next build` and `storybook build` end by themselves. */
const SERVERS: Readonly<Record<string, readonly (string | undefined)[]>> = {
    next: ["dev", "start"],
    storybook: ["dev"],
    vite: [undefined, "dev", "serve", "preview"],
    "start-storybook": [undefined],
}

/** The package scripts that serve, by the names the apps give them. */
const SERVER_SCRIPT = /^(?:dev|start|serve|preview|storybook)(?::(?!build)[\w:-]+)?$/u

/** Whether an npm or npx command starts a server: a long-lived one, whose estimate must not be held for good. Pure. */
export const isServer = (argv: readonly string[]): boolean => {
    const words = argv.slice(1).filter((word) => !word.startsWith("-"))
    if (argv[0] === "npm") {
        const at = argv[1] === "--prefix" ? 1 : 0
        const [verb, script] = words.slice(at)
        if (verb === "start") return true
        if (verb === "run" || verb === "run-script") return script !== undefined && SERVER_SCRIPT.test(script)
        if (verb !== "exec") return false
        words.splice(0, at + 1)
    } else if (argv[0] !== "npx") return false
    const [tool, verb] = words
    const verbs = tool === undefined ? undefined : SERVERS[tool]
    // An option before the verb (`vite --port 1`) leaves its value there: a word that is no `build` is then an operand.
    return verbs !== undefined && (verbs.includes(verb) || (verbs.includes(undefined) && verb !== "build" && verb !== "optimize"))
}

/** What a measured server books: its tree with the margin. Its share of the page budget is what its first booking took beyond the free RAM, moved by as much. Pure. */
export const serverBooking = (admitted: { readonly weight: number; readonly pageMb: number }, treeMb: number, margin: number): { readonly weight: number; readonly pageMb: number } => {
    const weight = Math.ceil(treeMb * margin)
    return { weight, pageMb: Math.max(0, weight - (admitted.weight - admitted.pageMb)) }
}

/** The CPU time of the process tree of `root`, by process; null on a host whose table carries none. */
const treeCpu = (root: number, rows: readonly HostProcess[]): ReadonlyMap<number, number> | null => {
    const found = new Map<number, number>()
    const wanted = new Set([root])
    for (let grown = true; grown;) {
        grown = false
        for (const row of rows) {
            if (found.has(row.pid) || !(wanted.has(row.pid) || wanted.has(row.ppid))) continue
            if (row.cpuMs === null) return null
            wanted.add(row.pid)
            found.set(row.pid, row.cpuMs)
            grown = true
        }
    }
    return found
}

/** One reading of a server: what it takes now, and whether it worked since the last one (undefined: the host does not say, or it is the first). */
export interface ServerReading {
    readonly treeMb: number
    readonly worked: boolean | undefined
}

/** Measures the server `pid` until the returned stop is called: first once it is up, then every measureSeconds. A reading that fails is left out. */
export const followServer = (pid: number, rules: ServerRules, seen: (reading: ServerReading) => void, list: () => Promise<HostProcess[] | string> = () => listProcesses()): (() => void) => {
    let stopped = false
    let timer: NodeJS.Timeout | undefined
    let before: { readonly at: number; readonly cpu: ReadonlyMap<number, number> } | undefined
    const measure = async (): Promise<void> => {
        const rows = await list().catch(() => "unreadable")
        if (stopped) return
        const tree = typeof rows === "string" ? undefined : treeSample(pid, rows)
        if (typeof rows !== "string" && tree !== undefined && tree.mb > 0) {
            const at = Date.now()
            const cpu = treeCpu(pid, rows)
            const used = cpu === null || before === undefined ? undefined : [...cpu].reduce((sum, [one, ms]) => sum + Math.max(0, ms - (before?.cpu.get(one) ?? 0)), 0)
            const worked = used === undefined || before === undefined ? undefined : used * 100 >= rules.idleCpuPercent * Math.max(1, at - before.at)
            before = cpu === null ? undefined : { at, cpu }
            seen({ treeMb: tree.mb, worked })
        }
        plan(rules.measureSeconds)
    }
    const plan = (seconds: number): void => {
        timer = setTimeout(() => { void measure() }, seconds * 1000)
        timer.unref()
    }
    plan(rules.upSeconds)
    return () => {
        stopped = true
        clearTimeout(timer)
    }
}

/** The line that names a server under a slot nobody has used for `idleMinutes`; undefined for one that works and for any other command. Pure. */
export const idleServer = (row: { readonly workedAt: string | null; readonly label: string; readonly pid: number; readonly weight: number; readonly cwd: string }, idleMinutes: number | undefined, nowMs: number): string | undefined => {
    if (row.workedAt === null || idleMinutes === undefined) return undefined
    const seconds = Math.round((nowMs - Date.parse(row.workedAt)) / 1000)
    if (seconds < idleMinutes * 60) return undefined
    return `idle server: ${row.label} (pid ${String(row.pid)}, ${row.cwd}) served nothing for ${waited(seconds)} and holds ${String(row.weight)} MiB and its slot; its lane can stop it`
}
