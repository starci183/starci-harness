// The Docker sweep against a scripted docker: it lists only dangling images and dangling volumes, keeps every volume whose name is not 64 hex (a
// named volume such as a registry's storage), removes in batches of the configured size, records docker's refusals as kept, logs every removal on
// --execute and nothing on a dry run, and answers unreachable without touching anything when the engine is down.
import assert from "node:assert/strict"
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import type { ToolRun } from "../../shared/exec.js"
import { anonymousVolumes, batches, janitorDockerArgs, reclaimedOf, sweepDocker, sweepLines } from "./docker-janitor.js"
import type { DockerRunner } from "./docker-janitor.js"

const hex = (n: number): string => n.toString(16).padStart(64, "0")
const ok = (stdout = ""): ToolRun => ({ exitCode: 0, stdout, stderr: "", timedOut: false })

/** A docker whose store holds `images` dangling images and `volumes` dangling volumes; `inUse` volumes are refused on rm. Records every call. */
const scripted = (store: { images: string[]; volumes: string[]; inUse?: string[]; down?: boolean }): { readonly docker: DockerRunner; readonly calls: string[][] } => {
    const calls: string[][] = []
    const docker: DockerRunner = (args) => {
        calls.push([...args])
        const [verb, sub, ...rest] = args
        if (verb === "info") return Promise.resolve(store.down === true ? { exitCode: 1, stdout: "", stderr: "error during connect: the docker engine is not running", timedOut: false } : ok("29.0.0"))
        if (verb === "image" && sub === "ls") return Promise.resolve(ok(store.images.map((id) => `sha256:${id}`).join("\n")))
        if (verb === "volume" && sub === "ls") return Promise.resolve(ok(store.volumes.join("\n")))
        if (verb === "builder") return Promise.resolve(ok("ID\tRECLAIMABLE\tSIZE\nabc\ttrue\t1GB\nTotal:\t1.5GB\n"))
        if (verb === "image" && sub === "rm") return Promise.resolve(ok(rest.map((id) => `Deleted: sha256:${id}`).join("\n")))
        if (verb === "volume" && sub === "rm") {
            const refused = rest.filter((name) => store.inUse?.includes(name) === true)
            return Promise.resolve({ exitCode: refused.length > 0 ? 1 : 0, stdout: rest.filter((name) => !refused.includes(name)).join("\n"), stderr: refused.map((name) => `Error response from daemon: remove ${name}: volume is in use`).join("\n"), timedOut: false })
        }
        return Promise.resolve({ exitCode: 1, stdout: "", stderr: `unexpected docker ${args.join(" ")}`, timedOut: false })
    }
    return { docker, calls }
}

void test("pure helpers: batches, the anonymous-volume filter and the reclaimed total", () => {
    assert.deepEqual(batches([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]])
    assert.deepEqual(batches([], 50), [])
    assert.deepEqual(anonymousVolumes(`${hex(1)}\nstarci-local-registry-storage\napp_db_data\n${hex(2)}\n${hex(0xabc).toUpperCase()}\n`), [hex(1), hex(2)])
    assert.equal(reclaimedOf("ID\nTotal:\t14.2GB\n"), "14.2GB")
    assert.equal(reclaimedOf("nothing"), null)
})

void test("a dry run lists the candidates, keeps named volumes out, removes and logs nothing", async () => {
    const dir = mkdtempSync(join(tmpdir(), "starci-docker-janitor-"))
    try {
        const { docker, calls } = scripted({ images: [hex(10)], volumes: [hex(1), "starci-local-registry-storage", hex(2)] })
        const sweep = await sweepDocker({ buildCacheHours: 72, batch: 50 }, false, join(dir, "_docker-janitor.log"), docker)
        assert.deepEqual(sweep.volumes.candidates, [hex(1), hex(2)])
        assert.deepEqual(sweep.images.candidates, [hex(10)])
        assert.ok(calls.every((call) => call[1] !== "rm" && call[0] !== "builder"), "a dry run removes nothing")
        assert.ok(calls.some((call) => call.join(" ") === "volume ls --quiet --filter dangling=true"))
        assert.ok(calls.some((call) => call.join(" ") === "image ls --quiet --no-trunc --filter dangling=true"))
        assert.equal(existsSync(join(dir, "_docker-janitor.log")), false)
        assert.match(sweepLines(sweep)[0] ?? "", /2 unused anonymous volume\(s\); dry run/)
    } finally {
        rmSync(dir, { recursive: true, force: true })
    }
})

void test("--execute prunes old build cache, removes in batches, keeps what docker refuses and logs every removal", async () => {
    const dir = mkdtempSync(join(tmpdir(), "starci-docker-janitor-"))
    try {
        const volumes = Array.from({ length: 120 }, (_unused, at) => hex(at + 1))
        const { docker, calls } = scripted({ images: [hex(500), hex(501)], volumes: [...volumes, "named-data"], inUse: [hex(7)] })
        const log = join(dir, "_docker-janitor.log")
        const sweep = await sweepDocker({ buildCacheHours: 72, batch: 50 }, true, log, docker)
        assert.ok(calls.some((call) => call.join(" ") === "builder prune --force --filter until=72h"))
        const volumeRms = calls.filter((call) => call[0] === "volume" && call[1] === "rm")
        assert.deepEqual(volumeRms.map((call) => call.length - 2), [50, 50, 20])
        assert.ok(volumeRms.every((call) => !call.includes("named-data")), "a named volume is never passed to rm")
        assert.ok(calls.every((call) => !call.includes("-f") || call[0] === "builder"), "no rm is forced")
        assert.equal(sweep.volumes.removed.length, 119)
        assert.deepEqual(sweep.images.removed, [hex(500), hex(501)])
        assert.equal(sweep.buildCache.reclaimed, "1.5GB")
        assert.match(sweep.volumes.refused[0] ?? "", /volume is in use/)
        const logged = readFileSync(log, "utf8")
        assert.equal(logged.match(/removed volume /g)?.length, 119)
        assert.match(logged, /removed image /)
        assert.match(logged, /pruned build cache unused for 72 h: 1\.5GB reclaimed/)
        assert.match(logged, /kept volume: .*volume is in use/)
    } finally {
        rmSync(dir, { recursive: true, force: true })
    }
})

void test("an engine that does not answer is not swept and nothing else is called", async () => {
    const { docker, calls } = scripted({ images: [hex(1)], volumes: [hex(1)], down: true })
    const sweep = await sweepDocker({ buildCacheHours: 72, batch: 50 }, true, null, docker)
    assert.equal(sweep.reachable, false)
    assert.deepEqual(calls, [["info", "--format", "{{.ServerVersion}}"]])
    assert.match(sweepLines(sweep)[0] ?? "", /not swept \(the docker engine does not answer/)
})

void test("janitorDockerArgs passes the sweep's light calls and refuses a build, a run or compose", () => {
    for (const args of [["info", "--format", "{{.ServerVersion}}"], ["image", "ls", "--quiet"], ["image", "rm", "abc"], ["volume", "ls"], ["volume", "rm", "abc"], ["builder", "prune", "--force"]]) {
        assert.deepEqual(janitorDockerArgs(args), args)
    }
    for (const args of [["build", "."], ["run", "--rm", "x"], ["image", "build", "."], ["builder", "build", "."], ["compose", "up"], []]) {
        assert.throws(() => janitorDockerArgs(args), /only light docker calls/)
    }
})
