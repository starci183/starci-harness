// `starci docker build|up|down` against a door the spec plays: no container of this machine is touched.
import assert from "node:assert/strict"
import test from "node:test"
import { Refusal } from "../../shared/errors.js"
import type { RunRequest, RunResult, run } from "../../shared/process/index.js"
import { handedOn } from "../../shared/outcome.js"
import { dockerRun } from "./docker.js"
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

/** A door that runs nothing and keeps what it was asked. */
const fake = (answer: Partial<RunResult> = {}): { readonly door: typeof run; readonly asked: RunRequest[] } => {
    const asked: RunRequest[] = []
    const at = "2026-12-24T00:00:00.000Z"
    return { asked, door: (request) => { asked.push(request); return Promise.resolve({ id: "r1", state: "passed", exitCode: 0, stdout: "", stderr: "", queuedAt: at, startedAt: at, endedAt: at, ...answer }) } }
}

void test("build, up and down each are one run of the docker client, whose end is the command's own", async () => {
    for (const [command, label, words, argv] of [
        ["build", "docker build", ["-t", "app", "."], ["docker", "build", "--tag=app", "."]],
        ["up", "docker compose up", ["web"], ["docker", "compose", "up", "--detach", "web"]],
        ["down", "docker compose down", ["-p", "x"], ["docker", "compose", "--project-name=x", "down"]],
    ] as const) {
        const { door, asked } = fake({ state: "failed", exitCode: 17 })
        const ended = await dockerRun(label, readWords(command, words), { cwd: "." }, door)
        assert.deepEqual(asked, [{ kind: "appBuild", label, cwd: ".", argv }])
        assert.deepEqual([ended.state, ended.exitCode], ["failed", 17])
    }
})

void test("the facts of a step reach the docker client", async () => {
    const step = { env: { TAG: "7" }, timeoutMs: 5000, maxOutputBytes: 1000 }
    const { door, asked } = fake()
    await dockerRun("docker build", readWords("build", ["."]), { cwd: ".", ...handedOn({ json: true, step }, undefined) }, door)
    const [request] = asked
    assert.ok(request)
    assert.deepEqual({ env: request.env, timeoutMs: request.timeoutMs, maxOutputBytes: request.maxOutputBytes }, step)
})
