import assert from "node:assert/strict"
import { test } from "node:test"
import type { HostProcess } from "../../shared/process-table.js"
import { idleServer } from "../host/load.js"
import { headOf } from "./heavy.js"
import { followServer, isServer, serverBooking } from "./server-booking.js"
import type { ServerReading } from "./server-booking.js"

void test("a command that serves is told from one that ends", () => {
    const serves = ["npx next dev -p 4330", "npx --no-install next start", "npx storybook dev -p 6006", "npx vite", "npx vite --port 5000", "npx vite preview", "npm run dev", "npm --prefix fe run storybook", "npm start", "npm run dev:web", "npm exec -- next dev"]
    const ends = ["npx next build", "npx storybook build", "npx vite build", "npm run build", "npm run storybook:build", "npm ci", "npx jest", "npx tsc -p x", "npm test", "node server.js"]
    assert.deepEqual(serves.filter((line) => !isServer(line.split(" "))), [])
    assert.deepEqual(ends.filter((line) => isServer(line.split(" "))), [])
})

void test("a measured server books its tree with the margin, and gives the page budget back first", () => {
    // The case of 2026-12-24: next dev was booked 4096 MiB, all of it from the page budget, and took 2047.
    assert.deepEqual(serverBooking({ weight: 4096, pageMb: 4096 }, 2047, 1.25), { weight: 2559, pageMb: 2559 })
    // 1000 of its 4096 lay in free RAM: that share stays there.
    assert.deepEqual(serverBooking({ weight: 4096, pageMb: 3096 }, 2047, 1.25), { weight: 2559, pageMb: 1559 })
    assert.deepEqual(serverBooking({ weight: 4096, pageMb: 1000 }, 1000, 1.25), { weight: 1250, pageMb: 0 })
    // A server that grew past its estimate books more, not less.
    assert.deepEqual(serverBooking({ weight: 4096, pageMb: 4096 }, 5000, 1.25), { weight: 6250, pageMb: 6250 })
})

const row = (pid: number, ppid: number, workingSetMb: number, cpuMs: number | null): HostProcess => ({ pid, ppid, name: "node", workingSetMb, commandLine: "", cpuMs, startedMs: 1, cwd: null })

/** The readings of a server whose process table is `tables`, one per measurement. */
const readings = async (tables: readonly HostProcess[][], wanted: number): Promise<ServerReading[]> => {
    const seen: ServerReading[] = []
    let at = 0
    await new Promise<void>((settle) => {
        const stop = followServer(1, { upSeconds: 0.02, measureSeconds: 0.05, margin: 1.25, idleMinutes: 1, idleCpuPercent: 3 }, (reading) => {
            seen.push(reading)
            if (seen.length === wanted) {
                stop()
                settle()
            }
        }, () => Promise.resolve(tables[Math.min(at++, tables.length - 1)] ?? []))
        // The timers of the watch never keep a CLI alive; the spec has to.
        const alive = setInterval(() => { if (seen.length >= wanted) clearInterval(alive) }, 10)
    })
    return seen
}

void test("a server is measured as its whole tree, and worked only when that tree used CPU", async () => {
    const seen = await readings([
        [row(1, 0, 100, 10), row(2, 1, 900, 5000), row(9, 0, 7000, 0)],
        [row(1, 0, 100, 10), row(2, 1, 900, 5000), row(9, 0, 7000, 90_000)],
        [row(1, 0, 100, 10), row(2, 1, 900, 5000), row(3, 2, 500, 4000)],
    ], 3)
    assert.deepEqual(seen, [{ treeMb: 1000, worked: undefined }, { treeMb: 1000, worked: false }, { treeMb: 1500, worked: true }])
})

void test("a host whose table carries no CPU time measures the memory and never says idle", async () => {
    const seen = await readings([[row(1, 0, 100, null)]], 2)
    assert.deepEqual(seen, [{ treeMb: 100, worked: undefined }, { treeMb: 100, worked: undefined }])
})

void test("the head of the queue is the oldest command a running one waits for, whoever asked before it", () => {
    const slot = (id: string, state: "running" | "waiting", parentId: string | null): { id: string; state: "running" | "waiting"; parentId: string | null } => ({ id, state, parentId })
    assert.equal(headOf([slot("r", "running", null), slot("sync", "waiting", null), slot("tsc", "waiting", "r"), slot("jest", "waiting", "r")])?.id, "tsc")
    assert.equal(headOf([slot("n", "running", "r"), slot("sync", "waiting", null)])?.id, "sync")
    assert.equal(headOf([slot("r", "running", null)]), undefined)
})

void test("host load names a server that served nothing for the limit, and nothing else", () => {
    const at = Date.parse("2026-12-24T02:00:00Z")
    const server = { workedAt: "2026-12-24T01:30:00Z", label: "slot run shoot: npx next dev", pid: 7, weight: 2559, cwd: "/lane/fe" }
    assert.equal(idleServer(server, 20, at), "idle server: slot run shoot: npx next dev (pid 7, /lane/fe) served nothing for 30m and holds 2559 MiB and its slot; its lane can stop it")
    assert.equal(idleServer({ ...server, workedAt: "2026-12-24T01:45:00Z" }, 20, at), undefined)
    assert.equal(idleServer({ ...server, workedAt: null }, 20, at), undefined, "a command that is no server")
})
