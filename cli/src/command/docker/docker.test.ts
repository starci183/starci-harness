// `starci docker build|up|down` against a docker client the spec plays: no container of this machine is touched.
import assert from "node:assert/strict"
import test from "node:test"
import { Refusal } from "../../shared/errors.js"
import { EXIT_TIMEOUT } from "../../shared/exec.js"
import type { RunOptions } from "../../shared/exec.js"
import { TIMED_OUT } from "../../shared/heavy/index.js"
import type { RunRequest, RunResult } from "../../shared/heavy/index.js"
import { handedOn } from "../../shared/outcome.js"
import { dockerBuild, dockerDown, dockerUp, outsidePool } from "./docker.js"
import type { DockerPorts } from "./docker.js"
import { usageMb } from "./peak.js"
import { dockerArgv, readWords } from "./words.js"
import type { DockerCommand } from "./words.js"

const refusal = (code: string) => (error: unknown): boolean => error instanceof Refusal && error.code === code

const DELETING: readonly (readonly [DockerCommand, readonly string[]])[] = [
    ["down", ["-v"]],
    ["down", ["--volumes"]],
    ["down", ["--volume"]],
    ["down", ["--volumes=true"]],
    ["down", ["--volumes=false"]],
    ["down", ["--VOLUMES"]],
    ["down", ["-v=true"]],
    ["down", ["-vt", "5"]],
    ["down", ["--timeout", "5", "-v"]],
    ["down", ["-t", "-v"]],
    ["down", ["-f", "-v"]],
    ["down", ["--remove-orphans", "--volumes", "web"]],
    ["down", ["web", "-v"]],
    ["down", ["--", "-v"]],
    ["down", ["--rmi", "all"]],
    ["down", ["--rmi=local"]],
    ["down", ["prune"]],
    ["up", ["-V"]],
    ["up", ["-dV"]],
    ["up", ["--renew-anon-volumes"]],
    ["up", ["--renew-anon-volumes=true"]],
    ["up", ["-v"]],
    ["up", ["prune"]],
    ["build", ["prune"]],
    ["build", ["--prune", "."]],
]

for (const [command, words] of DELETING) {
    void test(`docker ${command} ${words.join(" ")} is refused: it deletes data`, () => {
        assert.throws(() => readWords(command, words), refusal("DOCKER_DELETES_DATA"))
    })
}

void test("a file or a project whose name holds a v is no delete", () => {
    assert.deepEqual(dockerArgv(readWords("down", ["-fvolumes.yaml", "-p", "vault", "-t5"])), ["docker", "compose", "--file=volumes.yaml", "--project-name=vault", "down", "--timeout=5"])
})

void test("an option the CLI does not know, or one that publishes or attaches, is refused", () => {
    for (const [command, words] of [["build", ["--push", "."]], ["build", ["--output=type=registry", "."]], ["up", ["--watch"]], ["up", ["--detach=false"]], ["up", ["--attach", "web"]], ["up", ["--"]], ["down", ["-x"]], ["down", ["-"]], ["down", ["--timeout"]], ["down", ["a b"]], ["build", []], ["build", ["a", "b"]]] as const) {
        assert.throws(() => readWords(command, words), refusal("CLI_USAGE"), `${command} ${words.join(" ")}`)
    }
})

void test("the argv is the one that was judged: project options before the command, up always detached", () => {
    assert.deepEqual(dockerArgv(readWords("up", ["--wait", "-f", "a.yaml", "--profile=dev", "web"])), ["docker", "compose", "--file=a.yaml", "--profile=dev", "up", "--detach", "--wait", "web"])
    assert.deepEqual(dockerArgv(readWords("up", ["-d"])), ["docker", "compose", "up", "--detach"])
    assert.deepEqual(dockerArgv(readWords("build", ["-t", "app", "--build-arg", "A=1; rm -rf /", "."])), ["docker", "build", "--tag=app", "--build-arg=A=1; rm -rf /", "."])
})

/** One moment of the project: its containers, and the memory `docker stats` prints for each (none: docker no longer knows it). */
type Moment = Readonly<Record<string, string | undefined>>

/** A docker that shows the moments in turn, the last one for good, and a `run` that plays the pool. */
const fake = (moments: readonly Moment[], options: { readonly config?: string | null; readonly exitCode?: number } = {}): { readonly ports: DockerPorts; readonly asked: RunRequest[]; readonly calls: string[][] } => {
    const asked: RunRequest[] = []
    const calls: string[][] = []
    let at = -1
    const answer = (stdout: string, exitCode = 0): { stdout: string; stderr: string; exitCode: number; timedOut: boolean } => ({ stdout, stderr: "", exitCode, timedOut: false })
    const ports: DockerPorts = {
        pace: { everyMs: 1, steady: 2, settleMs: 200 },
        client: (args) => {
            calls.push([...args])
            if (args.includes("config")) return Promise.resolve(options.config === null ? answer("", 1) : answer(options.config ?? "{\"services\":{\"web\":{\"image\":\"x\"}}}"))
            if (args.includes("ps")) {
                at = Math.min(at + 1, moments.length - 1)
                return Promise.resolve(answer(Object.keys(moments[at] ?? {}).join("\n")))
            }
            if (args[0] === "stats") {
                const now = Object.entries(moments[at] ?? {})
                if (now.some(([, usage]) => usage === undefined)) return Promise.resolve(answer("", 1))
                return Promise.resolve(answer(now.map(([id, usage]) => `${id}\t${String(usage)} / 7.6GiB`).join("\n")))
            }
            return Promise.resolve(answer("down out", options.exitCode ?? 0))
        },
        run: async (request) => {
            asked.push(request)
            request.onStart?.({ startedAt: "2026-12-24T00:00:00.000Z", reservedMb: 1 })
            await new Promise((done) => setTimeout(done, 10))
            const peakMb = (await request.containerPeakMb?.()) ?? null
            const at = "2026-12-24T00:00:00.000Z"
            return { id: "r1", state: "passed", exitCode: 0, stdout: "", stderr: "", peakMb, queuedAt: at, startedAt: at, endedAt: at } satisfies RunResult
        },
    }
    return { ports, asked, calls }
}

const up = async (moments: readonly Moment[], words: readonly string[] = [], options: Parameters<typeof fake>[1] = {}): Promise<number | null> => (await dockerUp(readWords("up", words), { cwd: "." }, fake(moments, options).ports)).peakMb

void test("up is measured from its containers together, at the most they held", async () => {
    assert.equal(await up([{ a: "100MiB", b: "1GiB" }, { a: "300MiB", b: "1GiB" }, { a: "200MiB", b: "1GiB" }]), 1324)
})

void test("up gives no figure, never a small one, when a container is gone, stopped, unread or still growing", async () => {
    assert.equal(await up([{ a: "100MiB", b: "900MiB" }, { a: "100MiB" }]), null, "b is gone")
    assert.equal(await up([{ a: "100MiB", b: "900MiB" }, { a: "100MiB", b: "0B" }]), null, "b has ended")
    assert.equal(await up([{ a: "100MiB", b: undefined }]), null, "docker stats failed")
    assert.equal(await up([{}]), null, "no container at all")
    assert.equal(await up(Array.from({ length: 1000 }, (_, index) => ({ a: `${String(2 ** Math.min(index, 300))}MiB` }))), null, "still growing when the time was up")
})

void test("up gives no figure when it may build: BuildKit works in no container of the project", async () => {
    const steady: readonly Moment[] = [{ a: "100MiB" }]
    const built = "{\"services\":{\"web\":{\"build\":{\"context\":\".\"}}}}"
    assert.equal(await up(steady, ["--build"]), null)
    assert.equal(await up(steady, [], { config: built }), null)
    assert.equal(await up(steady, [], { config: null }), null, "a config docker cannot read may build")
    assert.equal(await up(steady, ["--no-build"], { config: built }), 100)
    assert.equal(await up(steady, ["--no-start"]), null)
})

void test("build is an appBuild that is never stopped to be measured and has no figure", async () => {
    const { ports, asked } = fake([])
    const result = await dockerBuild(readWords("build", ["-t", "app", "."]), { cwd: "." }, ports)
    assert.equal(result.peakMb, null)
    assert.equal(asked[0]?.kind, "appBuild")
    assert.equal(asked[0].restartable, false)
    assert.equal(asked[0].label, "docker build")
    assert.equal(await asked[0].containerPeakMb?.(), null)
})

void test("down takes no place in the pool and passes docker's exit code on", async () => {
    const { ports, asked, calls } = fake([], { exitCode: 17 })
    const ended = await dockerDown(readWords("down", ["-p", "x"]), { cwd: "." }, ports)
    assert.equal(asked.length, 0)
    assert.deepEqual(calls, [["compose", "--project-name=x", "down"]])
    assert.equal(ended.exitCode, 17)
    assert.equal(ended.state, "failed")
})

void test("the facts of a step reach the docker client, in the pool and out of it, and a deadline is a stop", async () => {
    const step = { env: { TAG: "7" }, timeoutMs: 5000, maxOutputBytes: 1000, priority: 3 }
    const handed = handedOn({ json: true, step }, undefined)
    const { ports, asked } = fake([])
    await dockerBuild(readWords("build", ["."]), { cwd: ".", ...handed }, ports)
    const [request] = asked
    assert.ok(request)
    assert.deepEqual({ env: request.env, timeoutMs: request.timeoutMs, maxOutputBytes: request.maxOutputBytes, priority: request.priority }, step)
    const given: RunOptions[] = []
    const ended = await dockerDown(readWords("down", []), { cwd: ".", ...handed }, {
        ...ports,
        client: (_args, _cwd, options) => {
            given.push(options)
            return Promise.resolve({ stdout: "", stderr: "", exitCode: EXIT_TIMEOUT, timedOut: true })
        },
    })
    assert.deepEqual(given, [{ env: { TAG: "7" }, captureBytes: 1000, timeoutMs: 5000 }])
    assert.deepEqual([ended.state, ended.exitCode, ended.reason], ["stopped", null, TIMED_OUT])
})

void test("the client outside the pool takes a read or a down and nothing that starts work", () => {
    for (const args of [["stats", "--no-stream"], ["compose", "--file=up", "ps", "--all"], ["compose", "config"], ["compose", "--project-name=x", "down"]]) assert.equal(outsidePool(args), args)
    for (const args of [["build", "."], ["compose", "up"], ["compose", "--file=ps", "up"], ["compose", "run", "ps"], ["compose"], ["run", "x"], []]) assert.throws(() => outsidePool(args), refusal("DOCKER_OUTSIDE_POOL"), args.join(" "))
})

void test("docker's memory text is read in MiB", () => {
    assert.equal(usageMb("512KiB / 1GiB"), 0.5)
    assert.equal(usageMb("1.5GiB / 2GiB"), 1536)
    assert.equal(usageMb("0B / 0B"), 0)
    assert.equal(usageMb("-- / --"), null)
})
