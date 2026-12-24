import assert from "node:assert/strict"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { hostExecVerb } from "../os/exec.js"
import { Refusal, UsageError } from "../../shared/errors.js"
import type { VerbContext } from "../../shared/verb.js"
import {
    MAX_SCRIPT_BYTES,
    executeOsExec,
    parseStdinEnv,
    parseTimeoutSeconds,
    prepareOsExec,
    resolveRuntime,
    scrubOutput,
} from "./os-exec.js"

const stubContext = (cwd: string, progressLines: string[] = []): VerbContext => ({
    cwd,
    tree: "none",
    treeRoot: undefined,
    verbs: [],
    json: false,
    progress: (line) => {
        progressLines.push(line)
    },
    call: () => () => Promise.reject(new Error("this spec calls no command")),
})

void test("resolveRuntime selects direct command and argv strictly by lowercase extension", () => {
    assert.deepEqual(resolveRuntime("/tmp/a.ps1", "win32"), {
        runtime: "powershell",
        command: "powershell.exe",
        argv: ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", "/tmp/a.ps1"],
    })
    assert.deepEqual(resolveRuntime("/tmp/a.PS1", "linux"), {
        runtime: "powershell",
        command: "pwsh",
        argv: ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", "/tmp/a.PS1"],
    })
    assert.deepEqual(resolveRuntime("/tmp/a.sh", "linux"), {
        runtime: "bash",
        command: "bash",
        argv: ["-euo", "pipefail", "/tmp/a.sh"],
    })
    assert.deepEqual(resolveRuntime("/tmp/a.mjs"), {
        runtime: "node",
        command: process.execPath,
        argv: ["/tmp/a.mjs"],
    })
    assert.deepEqual(resolveRuntime("/tmp/a.MTS"), {
        runtime: "node",
        command: process.execPath,
        argv: ["/tmp/a.MTS"],
    })
    assert.throws(
        () => resolveRuntime("/tmp/a.bat"),
        (error: unknown) => error instanceof Refusal && error.code === "HOST_EXEC_RUNTIME_UNSUPPORTED",
    )
    assert.throws(
        () => resolveRuntime("/tmp/noext"),
        (error: unknown) => error instanceof Refusal && error.code === "HOST_EXEC_RUNTIME_UNSUPPORTED",
    )
})

void test("parseTimeoutSeconds and parseStdinEnv validate inputs strictly", () => {
    assert.equal(parseTimeoutSeconds(undefined), 600)
    assert.equal(parseTimeoutSeconds("1"), 1)
    assert.equal(parseTimeoutSeconds("3600"), 3600)
    for (const bad of ["0", "3601", "-1", "abc", "12.5"]) {
        assert.throws(() => parseTimeoutSeconds(bad), UsageError)
    }

    assert.deepEqual(parseStdinEnv("FOO, BAR_2", "alpha\r\nbeta\r\n"), { FOO: "alpha", BAR_2: "beta" })
    assert.deepEqual(parseStdinEnv("ONLY", "val"), { ONLY: "val" })
    assert.throws(() => parseStdinEnv("bad-name", "val"), UsageError)
    assert.throws(() => parseStdinEnv("DUP,DUP", "a\nb\n"), UsageError)
    assert.throws(
        () => parseStdinEnv("A,B", "only-one\n"),
        (error: unknown) => error instanceof Refusal && error.code === "HOST_EXEC_STDIN_LINES",
    )
    assert.throws(
        () => parseStdinEnv("A,B", "first\n\n"),
        (error: unknown) => error instanceof Refusal && error.code === "HOST_EXEC_STDIN_EMPTY",
    )
})

void test("scrubOutput redacts exact secret values (longest first) and pattern-matched secrets", () => {
    const fakeGithub = `ghp_${"A".repeat(36)}`
    const text = `token=my-secret-longer and my-secret and ${fakeGithub}`
    const scrubbed = scrubOutput(text, ["my-secret", "my-secret-longer", ""])
    assert.equal(scrubbed.includes("my-secret"), false)
    assert.equal(scrubbed.includes(fakeGithub), false)
    assert.equal(scrubbed, "token=[REDACTED] and [REDACTED] and [redacted:github-token]")
})

void test("prepareOsExec validates script existence, size, cwd, and install guard", () => {
    const root = mkdtempSync(join(tmpdir(), "starci-os-exec-prep-"))
    try {
        assert.throws(
            () => prepareOsExec({ script: join(root, "missing.mjs"), cwd: root }),
            (error: unknown) => error instanceof Refusal && error.code === "HOST_EXEC_SCRIPT_MISSING",
        )
        const emptyFile = join(root, "empty.mjs")
        writeFileSync(emptyFile, "")
        assert.throws(
            () => prepareOsExec({ script: emptyFile, cwd: root }),
            (error: unknown) => error instanceof Refusal && error.code === "HOST_EXEC_SCRIPT_INVALID",
        )
        const hugeFile = join(root, "huge.mjs")
        writeFileSync(hugeFile, "a".repeat(MAX_SCRIPT_BYTES + 1))
        assert.throws(
            () => prepareOsExec({ script: hugeFile, cwd: root }),
            (error: unknown) => error instanceof Refusal && error.code === "HOST_EXEC_SCRIPT_INVALID",
        )
        const okFile = join(root, "ok.mjs")
        writeFileSync(okFile, "process.stdout.write('ok\\n')\n")
        assert.throws(
            () => prepareOsExec({ script: okFile, cwd: join(root, "no-such-dir") }),
            (error: unknown) => error instanceof Refusal && error.code === "HOST_EXEC_CWD_MISSING",
        )

        // Install guard refusal on a directory whose node_modules is a junction/symlink.
        const shared = join(root, "shared-nm")
        const work = join(root, "work")
        mkdirSync(shared)
        mkdirSync(work)
        symlinkSync(shared, join(work, "node_modules"), process.platform === "win32" ? "junction" : "dir")
        const guardedScript = join(root, "install.sh")
        writeFileSync(guardedScript, "# comment: npm ci\necho start\nnpm ci\n")
        assert.throws(
            () => prepareOsExec({ script: guardedScript, cwd: work }),
            (error: unknown) => error instanceof Refusal && error.code === "HOST_EXEC_GUARD_DENIED",
        )
        const commentOnly = join(root, "comment.sh")
        writeFileSync(commentOnly, "# npm ci\necho safe\n")
        const prepared = prepareOsExec({ script: commentOnly, cwd: work })
        assert.equal(prepared.runtime, "bash")
    } finally {
        const linked = join(root, "work", "node_modules")
        if (existsSync(linked)) rmSync(linked)
        rmSync(root, { recursive: true, force: true })
    }
})

void test("hostExecVerb dry-run prints runtime, sha256 and script without executing", async () => {
    const root = mkdtempSync(join(tmpdir(), "starci-os-exec-dry-"))
    try {
        const marker = join(root, "ran.txt")
        const script = join(root, "hello.mjs")
        writeFileSync(script, `import { writeFileSync } from "node:fs"\nwriteFileSync(${JSON.stringify(marker)}, "ran")\n`)
        const result = await hostExecVerb.run(stubContext(root), {
            script,
            cwd: root,
            "stdin-env": undefined,
            timeout: "30",
            execute: false,
        })
        assert.equal(result.data.execute, false)
        assert.equal(result.data.runtime, "node")
        assert.equal(result.data.cwd, root)
        assert.equal(result.data.sha256.length, 64)
        assert.match(result.message, /dry run/)
        assert.match(result.message, / {2}\| import \{ writeFileSync \}/)
        assert.equal(existsSync(marker), false)
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
})

void test("executeOsExec runs .mjs directly, passes stdin-env secrets, scrubs output and logs JSON audit line", async () => {
    const root = mkdtempSync(join(tmpdir(), "starci-os-exec-run-"))
    try {
        const script = join(root, "echo-secret.mjs")
        const secretValue = "ultra-secret-value-987654"
        writeFileSync(
            script,
            [
                "process.stdout.write(`out:${process.env.MY_SECRET ?? ''}\\n`)",
                "process.stderr.write(`err:${process.env.MY_SECRET ?? ''}\\n`)",
            ].join("\n"),
        )
        const prepared = prepareOsExec({ script, cwd: root, timeout: "30" })
        const streamed: { readonly line: string; readonly stream: "stdout" | "stderr" }[] = []
        const logFile = join(root, "state", "os-exec.log")
        const executed = await executeOsExec(prepared, {
            secrets: { MY_SECRET: secretValue },
            onLine: (line, stream) => {
                streamed.push({ line, stream })
            },
            logFile,
        })
        assert.equal(executed.exitCode, 0)
        assert.equal(executed.timedOut, false)
        assert.equal(executed.stdout, "out:[REDACTED]")
        assert.equal(executed.stderr, "err:[REDACTED]")
        assert.equal(streamed.some((entry) => entry.line.includes(secretValue)), false)
        assert.deepEqual(streamed, [
            { line: "out:[REDACTED]", stream: "stdout" },
            { line: "err:[REDACTED]", stream: "stderr" },
        ])

        const logText = readFileSync(logFile, "utf8").trim()
        assert.equal(logText.includes(secretValue), false)
        const entry = JSON.parse(logText) as Record<string, unknown>
        assert.equal(entry.runtime, "node")
        assert.equal(entry.platform, process.platform)
        assert.equal(entry.cwd, root)
        assert.equal(entry.script, script)
        assert.equal(entry.sha256, prepared.sha256)
        assert.deepEqual(entry.stdinEnv, ["MY_SECRET"])
        assert.equal(entry.exitCode, 0)
        assert.equal(entry.timedOut, false)
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
})

void test("executeOsExec enforces timeout and returns non-zero exit code on failure", async () => {
    const root = mkdtempSync(join(tmpdir(), "starci-os-exec-fail-"))
    try {
        const failScript = join(root, "fail.mjs")
        writeFileSync(failScript, "process.exit(3)\n")
        const logFile = join(root, "os-exec.log")
        const failRun = await executeOsExec(prepareOsExec({ script: failScript, cwd: root }), { logFile })
        assert.equal(failRun.exitCode, 3)
        assert.equal(failRun.timedOut, false)

        const slowScript = join(root, "slow.mjs")
        writeFileSync(slowScript, "setTimeout(() => {}, 10_000)\n")
        const slowRun = await executeOsExec(prepareOsExec({ script: slowScript, cwd: root, timeout: "1" }), { logFile })
        assert.equal(slowRun.timedOut, true)
        assert.notEqual(slowRun.exitCode, 0)
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
})
