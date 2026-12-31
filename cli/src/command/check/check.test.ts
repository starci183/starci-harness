// The harness's own gate has one level: CI's light gates, then every package of the plan and the CLI with their lint and tests; a lane's gate and
// the train's run the same, closing with `check esm-dist`, and a step a record proves is reused (shared/release/harness-gate.ts).
import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { blockingFindings } from "../../shared/lane/lane-state.js"
import { verifyLightGates } from "./check.js"
import { ciGateJobs, ciLightGates, ESM_DIST, failingTests, failureMessage, harnessGateSteps, PREPARED_AT_ONCE, runHarnessGate } from "../../shared/release/harness-gate.js"
import { judgeSkews } from "./pins.js"
import { findingLines, tsSpecifierDeclarations } from "../../shared/release/check-steps.js"
import type { GateCache } from "../../shared/release/harness-gate.js"
import type { GateStep } from "../../shared/release/check-steps.js"
import type { Affected } from "../../shared/release/affected.js"
import { grammarProofNotices } from "../../shared/release/grammar-proof.js"

const SCRIPTS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
    "packages/grammar": { build: "tsc", typecheck: "tsc --noEmit", lint: "eslint .", test: "jest" },
    "packages/gallery": { build: "tsc", test: "jest" },
    "packages/tsconfig": {},
    cli: { build: "tsc", typecheck: "tsc --noEmit", lint: "eslint .", test: "node --test" },
}
const scriptsOf = (dir: string): Readonly<Record<string, string>> => SCRIPTS[dir] ?? {}

const plan = (over: Partial<Affected> = {}): Affected => ({
    base: "b".repeat(40), head: "h".repeat(40), full: false, changed: ["packages/grammar/src/a.ts"],
    packages: [
        { name: "@starci/grammar", dir: "packages/grammar", build: ["packages/tsconfig", "packages/grammar"] },
        { name: "@starci/gallery", dir: "packages/gallery", build: ["packages/tsconfig", "packages/grammar", "packages/gallery"] },
    ],
    cliBuild: ["cli"], harness: false, matrix: { include: [] }, summary: ["base b head h", "packages: grammar, gallery"], graph: [],
    ...over,
})

const LIGHT = [["check", "shape"], ["contexts", "anchor"]]

const named = (steps: readonly GateStep[]): string[] => steps.map((step) => `${step.kind} ${step.dir}${step.args === undefined ? "" : ` ${step.args.join(" ")}`}`)

void test("each build order is installed and built once, every package and the CLI is linted and tested, the light gates run first and the closing gates last", () => {
    const steps = named(harnessGateSteps(plan(), scriptsOf, LIGHT, [ESM_DIST]))
    assert.deepEqual(steps, [
        "install cli",
        "build cli",
        "check . check shape",
        "check . contexts anchor",
        "install packages/tsconfig",
        "install packages/grammar",
        "build packages/grammar",
        "typecheck packages/grammar",
        "declarations packages/grammar",
        "lint packages/grammar",
        "test packages/grammar",
        "install packages/gallery",
        "build packages/gallery",
        "declarations packages/gallery",
        "test packages/gallery",
        "typecheck cli",
        "lint cli",
        "test cli",
        "check . check esm-dist",
    ])
})

void test("the CLI is judged whole whatever the plan names: the gate has no narrower form", () => {
    for (const harness of [false, true]) {
        const steps = named(harnessGateSteps(plan({ packages: [], harness }), scriptsOf, []))
        assert.deepEqual(steps, ["install cli", "build cli", "typecheck cli", "lint cli", "test cli"], "without closing gates nothing builds what no step needs")
    }
})

void test("a typecheck and a lint a package's npm test runs are steps of their own, once each, and the test step runs the rest", () => {
    const pkg = { build: "tsc", typecheck: "tsc --noEmit", lint: "eslint .", test: "npm run typecheck && npm run lint && node --test" }
    const steps = named(harnessGateSteps(plan({ packages: [{ name: "@starci/mail", dir: "packages/mail", build: ["packages/mail"] }] }), (dir): Readonly<Record<string, string>> => (dir === "packages/mail" ? pkg : {}), []))
    assert.deepEqual(steps.filter((step) => step.endsWith(" packages/mail")), ["install packages/mail", "build packages/mail", "typecheck packages/mail", "declarations packages/mail", "lint packages/mail", "test packages/mail"])
})

void test("a red light gate refuses the gate at once: the other light gates still run, no package step does; a run that judges every step (--fresh) goes on", async () => {
    const red = (ran: string[]) => (_root: string, step: GateStep) => {
        ran.push(named([step])[0] ?? "")
        return Promise.resolve(step.args?.includes("shape") === true ? { ok: false, output: "verdict: red" } : { ok: true, output: "" })
    }
    const ran: string[] = []
    const gate = await runHarnessGate("/r", plan(), scriptsOf, LIGHT, red(ran), undefined, undefined, undefined, false, [ESM_DIST])
    assert.deepEqual(ran, ["install cli", "build cli", "check . check shape", "check . contexts anchor"])
    assert.equal(gate.verdict, "red")
    assert.deepEqual(gate.findings.map((finding) => [finding.code, finding.message]), [["HARNESS_GATE_CHECK", "check check shape in . failed: verdict: red"]])
    const all: string[] = []
    await runHarnessGate("/r", plan(), scriptsOf, LIGHT, red(all), undefined, undefined, undefined, true, [ESM_DIST])
    assert.ok(all.includes("test cli") && all.includes("test packages/gallery"), all.join(", "))
})

/** A cache that proves the steps `stands` says and asks for nothing. */
const cacheOf = (stands: (step: GateStep) => boolean): GateCache => ({ line: "", forged: [], answer: (step) => (stands(step) ? { state: "stands" } : { state: "moved", units: [""] }), restored: () => Promise.resolve(false), keep: () => Promise.resolve(undefined), kept: () => Promise.resolve([]), built: () => undefined, ran: () => undefined, record: () => Promise.resolve({ files: [], contradicted: [] }) })

void test("the gate names what is to run before its first step starts, with the labels of the runs, and leaves out what a record proves", async () => {
    const order: string[] = []
    const plannedSteps: string[] = []
    await runHarnessGate("/r", plan(), scriptsOf, LIGHT, (_root, step) => {
        order.push(step.kind)
        return Promise.resolve({ ok: true, output: "" })
    }, () => undefined, cacheOf((step) => step.kind === "typecheck"), (steps) => {
        order.push("plan")
        plannedSteps.push(...steps.map((step) => `${step.kind ?? ""}: ${step.label}`))
    })
    assert.equal(order[0], "plan")
    assert.equal(order.length - 1, plannedSteps.length, "every step that ran was named, and no other")
    assert.deepEqual(plannedSteps.slice(0, 4), ["install: npm ci cli", "build: release gate: npm run build cli", "check: check shape", "task: contexts anchor"])
    assert.ok(!plannedSteps.some((step) => step.startsWith("tsc")))
})

void test("the light gates are the list of ci.yml's gates job itself, and a workflow without one is refused, never an empty list", () => {
    const listed = ciLightGates(readFileSync(new URL("../../../../.github/workflows/ci.yml", import.meta.url), "utf8")).map((args) => args.join(" "))
    for (const known of ["check heavy-sites", "check secrets --all", "check catalog"]) assert.ok(listed.includes(known), known)
    const jobs = ciGateJobs(readFileSync(new URL("../../../../.github/workflows/ci.yml", import.meta.url), "utf8"))
    assert.deepEqual(jobs, ["gate (repo) loosening, secret scan, harness shape", "gate (harness) catalog, CLI pins, publish shape, heavy spawn sites, contexts anchor"], "one job for each scope, by the name it has in a run")
    assert.equal(listed.length, 8, "every gate of every job, one on each line")
    for (const text of ["jobs: {}", "jobs: { gates: { strategy: { matrix: { include: [] } } } }"]) {
        assert.throws(() => ciLightGates(text), (error: unknown) => error instanceof Error && "code" in error && error.code === "HARNESS_GATE_CI_LIST")
    }
})

void test("a built declaration naming a .ts specifier is found; .js specifiers and a missing dist are clean", () => {
    const folder = mkdtempSync(join(tmpdir(), "gate-decl-"))
    try {
        assert.deepEqual(tsSpecifierDeclarations(folder), [])
        mkdirSync(join(folder, "dist", "sub"), { recursive: true })
        writeFileSync(join(folder, "dist", "index.d.ts"), 'export * from "./a.js"\n')
        writeFileSync(join(folder, "dist", "sub", "b.d.ts"), 'import type { A } from "../a.js"\nexport type B = import("./c.ts").C\n')
        assert.deepEqual(tsSpecifierDeclarations(folder), ["dist/sub/b.d.ts:2"])
    } finally {
        rmSync(folder, { recursive: true, force: true })
    }
})

void test("a red build skips what needs it, names the folder in a finding `lane gate` reads, and every other step still runs", async () => {
    const ran: string[] = []
    const gate = await runHarnessGate("/r", plan(), scriptsOf, [], (_root, step) => {
        ran.push(`${step.kind} ${step.dir}`)
        return Promise.resolve(step.kind === "build" && step.dir === "packages/grammar" ? { ok: false, output: "TS2322 in src/a.ts" } : { ok: true, output: "" })
    })
    assert.equal(gate.verdict, "red")
    assert.deepEqual(ran, ["install packages/tsconfig", "install packages/grammar", "build packages/grammar", "install cli", "build cli", "typecheck cli", "lint cli", "test cli"], "grammar's own steps and gallery (which builds against it) are skipped; the CLI needs neither")
    assert.deepEqual(gate.findings.map((finding) => [finding.code, finding.path]), [["HARNESS_GATE_BUILD", "packages/grammar"]])
    assert.deepEqual(blockingFindings(JSON.stringify({ ok: false, data: gate })), [{ code: "HARNESS_GATE_BUILD", path: "packages/grammar", message: gate.findings[0]?.message ?? "" }], "lane gate reads the verdict from the --json envelope")
    const green = await runHarnessGate("/r", plan(), scriptsOf, [], () => Promise.resolve({ ok: true, output: "" }))
    assert.equal(green.verdict, "green")
    assert.deepEqual(blockingFindings(JSON.stringify({ data: green })), [])
})

void test("the typechecks of the folders run together, the other steps in order, and the result reads in step order with a red typecheck named", async () => {
    let active = 0
    let most = 0
    const release: (() => void)[] = []
    const started: string[] = []
    const pending = runHarnessGate("/r", plan({ harness: true }), scriptsOf, [], async (_root, step) => {
        started.push(`${step.kind} ${step.dir}`)
        if (step.kind !== "typecheck") return { ok: true, output: "" }
        active += 1
        most = Math.max(most, active)
        await new Promise<void>((resolve) => release.push(resolve))
        active -= 1
        return step.dir === "cli" ? { ok: false, output: "TS2322 in src/a.ts" } : { ok: true, output: "" }
    })
    // Both typechecks are in flight before either finishes: the second started while the first still ran.
    for (let waited = 0; release.length < 2 && waited < 200; waited += 1) await new Promise<void>((resolve) => setTimeout(resolve, 5))
    assert.equal(release.length, 2, "both typechecks started before either finished")
    release.forEach((go) => {
        go()
    })
    const gate = await pending
    assert.equal(most, 2)
    assert.deepEqual(gate.steps.map((step) => `${step.kind} ${step.dir}`), named(harnessGateSteps(plan({ harness: true }), scriptsOf, [])).map((line) => line.replace(/ $/, "")))
    assert.deepEqual(gate.findings.map((finding) => [finding.code, finding.path]), [["HARNESS_GATE_TYPECHECK", "cli"]])
    assert.equal(gate.verdict, "red")
})

void test("a red package test names its failing tests from node's TAP and spec reporters, once each, and keeps the run's last lines", () => {
    const tap = ["TAP version 13", "# Subtest: renders the empty state", "not ok 3 - renders the empty state", "  ---", "ok 4 - Chip renders", "not ok 5 - grammar version matches # TODO"].join("\n")
    assert.deepEqual(failingTests(tap), ["renders the empty state", "grammar version matches"])
    const spec = ["▶ empty states", "  ✖ renders the empty state (12.5ms)", "✖ empty states (13ms)", "ℹ fail 1", "✖ failing tests:", "", "test at src/empty.spec.ts:40:1", "✖ renders the empty state (12.5ms)", "  TypeError: Cannot read properties of undefined (reading 'ready')"].join("\n")
    assert.deepEqual(failingTests(spec), ["renders the empty state", "empty states"])
    assert.deepEqual(failingTests("src/a.ts(3,1): error TS2322\nnpm error code 2"), [], "a run that failed in its typecheck names no test")

    const step: GateStep = { dir: "packages/grammar", kind: "test" }
    const message = failureMessage(step, `${spec}\n${Array.from({ length: 40 }, (_, line) => `line ${String(line)}`).join("\n")}`)
    const [first, ...rest] = message.split("\n")
    assert.equal(first, "test in packages/grammar failed: 2 failing: renders the empty state; empty states")
    assert.deepEqual(rest, Array.from({ length: 15 }, (_, line) => `line ${String(line + 25)}`), "the last 15 lines follow the names")
    assert.match(failureMessage(step, "error TS2322\nnpm error code 2"), /^test in packages\/grammar failed: no failing test named \(the run stopped before or outside its tests: see its last lines\)\nerror TS2322\nnpm error code 2$/)
    const many = failureMessage(step, Array.from({ length: 11 }, (_, n) => `not ok ${String(n + 1)} - t${String(n)}`).join("\n"))
    assert.match(many.split("\n")[0] ?? "", /11 failing: t0; t1; t2; t3; t4; t5; t6; t7; \+3 more$/)
    assert.ok(failureMessage(step, "x".repeat(10_000)).length <= 2400)
    assert.equal(failureMessage({ dir: "packages/grammar", kind: "build" }, "TS2322"), "build in packages/grammar failed: TS2322")

    const lines = findingLines({ code: "HARNESS_GATE_TEST", path: "packages/grammar", message })
    assert.equal(lines[0], "  HARNESS_GATE_TEST packages/grammar test in packages/grammar failed: 2 failing: renders the empty state; empty states")
    assert.equal(lines.length, 16)
    assert.equal(lines.at(-1), "      line 39")
    assert.deepEqual(findingLines({ code: "HARNESS_GATE_BUILD", path: "packages/grammar", message: "build failed\nmore" }), ["  HARNESS_GATE_BUILD packages/grammar build failed", "      more"])
})

void test("a red typecheck names its first compiler errors, never npm's header; another red step its first words and its last lines", () => {
    const step: GateStep = { dir: "packages/eslint-canon-fe", kind: "typecheck" }
    const header = "\n> @starci/eslint-canon-fe@9.22.35 typecheck\n> tsc --noEmit\n\n"
    const errorAt = (line: number): string => `src/a.ts(${String(line)},1): error TS2322: Type 'string' is not assignable to type 'number'.`
    const one = failureMessage(step, `${header}${errorAt(3)}\n  The expected type comes from property 'x'.\nnpm error code 2\n`)
    assert.deepEqual(one.split("\n"), ["typecheck in packages/eslint-canon-fe failed: 1 compiler error(s)", errorAt(3)])
    const many = failureMessage(step, `${header}${Array.from({ length: 40 }, (_, line) => `${errorAt(line)}${"z".repeat(400)}`).join("\n")}`)
    const [first, ...errors] = many.split("\n")
    assert.equal(first, "typecheck in packages/eslint-canon-fe failed: 40 compiler error(s), the first 10")
    assert.equal(errors.length, 10)
    assert.match(errors[0] ?? "", /^src\/a\.ts\(0,1\): error TS2322: .+…$/u)
    assert.equal(findingLines({ code: "HARNESS_GATE_TYPECHECK", path: step.dir, message: many }).length, 11)
    const lint = failureMessage({ ...step, kind: "lint" }, `${header.replaceAll("typecheck", "lint")}/r/src/a.ts\n  3:1  error  Missing comment  jsdoc/require-jsdoc\n\n1 problem`)
    assert.deepEqual(lint.split("\n"), ["lint in packages/eslint-canon-fe failed: /r/src/a.ts", "  3:1  error  Missing comment  jsdoc/require-jsdoc", "1 problem"])
    assert.equal(failureMessage(step, header), "typecheck in packages/eslint-canon-fe failed: it said nothing")
})

void test("a red package test is a blocking finding `lane gate` reads with its failing names, and the rest of the gate still runs", async () => {
    const ran: string[] = []
    const gate = await runHarnessGate("/r", plan(), scriptsOf, [], (_root, step) => {
        ran.push(`${step.kind} ${step.dir}`)
        return Promise.resolve(step.kind === "test" && step.dir === "packages/grammar" ? { ok: false, output: "not ok 1 - renders the empty state\nnpm error code 1" } : { ok: true, output: "" })
    })
    assert.equal(gate.verdict, "red")
    assert.ok(ran.includes("test packages/gallery"), "a red test skips nothing after it")
    const read = blockingFindings(JSON.stringify({ ok: false, data: gate }))
    assert.deepEqual(read?.map((finding) => [finding.code, finding.path, finding.message.split("\n")[0]]), [["HARNESS_GATE_TEST", "packages/grammar", "test in packages/grammar failed: 1 failing: renders the empty state"]])
})

void test("long failing names never push the last lines out: the names line and each tail line are cut, and all 15 last lines are kept", () => {
    const step: GateStep = { dir: "packages/eslint-grammar", kind: "test" }
    const names = Array.from({ length: 6 }, (_, n) => `not ok ${String(n + 1)} - group ${String(n)}: ${"a long description of what the test proves ".repeat(8)}`)
    const tail = Array.from({ length: 40 }, (_, line) => `line ${String(line)} ${"y".repeat(300)}`)
    const message = failureMessage(step, [...names, ...tail].join("\n"))
    const [first = "", ...rest] = message.split("\n")
    assert.ok(message.length <= 2400)
    assert.match(first, /^test in packages\/eslint-grammar failed: 6 failing: group 0: /)
    assert.ok(first.length <= 600, "the names line is capped")
    assert.equal(rest.length, 15, "all 15 last lines fit")
    assert.match(rest[0] ?? "", /^line 25 y+…$/)
    assert.match(rest.at(-1) ?? "", /^line 39 y+…$/)
    assert.equal(findingLines({ code: "HARNESS_GATE_TEST", path: step.dir, message }).length, 16)
})

void test("a family's context counts as the proof of its component's change", () => {
    const changed = ["packages/grammar/src/offset-pop/frame/Ticket/index.tsx", "packages/grammar/src/stories/Ticket.stories.tsx"]
    const read = () => "Ticket"
    assert.equal(grammarProofNotices(changed, read).length, 1)
    assert.deepEqual(grammarProofNotices([...changed, "contexts/grammar/offset-pop.md"], read), [])
    assert.equal(grammarProofNotices([...changed, "contexts/grammar/core.md"], read).length, 1)
})

void test("only the run that proves the cache writes a CLI that trails this repository's own versions as a note; the release gate keeps it red", () => {
    const list = [["check", "shape"], ["check", "pins"]]
    assert.deepEqual(verifyLightGates(list, true), [["check", "shape"], ["check", "pins", "--note-own-version"]])
    assert.deepEqual(verifyLightGates(list, false), list)
    const skew = (name: string, expected: string): Parameters<typeof judgeSkews>[0][number] => ({ code: "CLI_PIN_SKEW", package: name, where: "cli/package.json dependencies", expected, found: "1.0.0" })
    const own = skew("@starci/hfs", "1.0.1")
    const foreign = skew("@starci/common", "9.0.0")
    const due = new Map([["@starci/hfs", "1.0.1"], ["@starci/common", "1.0.4"]])
    // npm serves both pins: the release gate and `check pins` by itself refuse both
    assert.deepEqual(judgeSkews([own, foreign], [false, false], due, false), { notes: [], pending: [], red: [own, foreign] })
    // the verify notes the own one and still refuses a pin that is not this repository's version
    assert.deepEqual(judgeSkews([own, foreign], [false, false], due, true), { notes: [own], pending: [], red: [foreign] })
    assert.deepEqual(judgeSkews([own], [true], due, true), { notes: [own], pending: [], red: [] })
})

/** One package on five folders: `base` alone, `left` and `right` on it, `free` alone, then the package on `left`, `right` and `free`. */
const branched = (): Affected => {
    const waits = (install: string[], build: string[] = install): { install: string[]; build: string[] } => ({ install, build })
    return plan({
        packages: [{
            name: "@starci/top", dir: "packages/top", build: ["packages/base", "packages/left", "packages/right", "packages/free", "packages/top"],
            waits: {
                "packages/base": waits([]), "packages/left": waits(["packages/base"]), "packages/right": waits([], ["packages/base"]), "packages/free": waits([]),
                "packages/top": waits(["packages/left"], ["packages/left", "packages/right", "packages/free"]),
            },
        }],
    })
}

/** A runner whose every step ends a turn later, keeping the order of the starts and the ends, and how many were under way at most. */
const slow = (red: readonly string[] = []) => {
    const seen: string[] = []
    let active = 0
    let most = 0
    const run = async (_root: string, step: GateStep): Promise<{ ok: boolean; output: string }> => {
        const name = `${step.kind} ${step.dir.replace("packages/", "")}`
        seen.push(`start ${name}`)
        active += 1
        most = Math.max(most, active)
        await new Promise<void>((resolve) => setTimeout(resolve, 5))
        active -= 1
        seen.push(`end ${name}`)
        return { ok: !red.includes(name), output: "" }
    }
    return { seen, run, most: () => most }
}

const topScripts = (dir: string): Readonly<Record<string, string>> => (dir === "cli" ? {} : { build: "tsc", lint: "eslint ." })
const at = (seen: readonly string[], line: string): number => {
    assert.ok(seen.includes(line), `${line} is among ${seen.join(", ")}`)
    return seen.indexOf(line)
}

void test("installs and builds that wait for no other run side by side, each after those it waits for, and the package's own steps after them all", async () => {
    const runner = slow()
    const gate = await runHarnessGate("/r", branched(), topScripts, [], runner.run)
    const seen = runner.seen
    assert.equal(gate.verdict, "green")
    for (const first of ["install right", "install free"]) assert.ok(at(seen, `start ${first}`) < at(seen, "end install base"), `${first} waits for nothing`)
    assert.ok(at(seen, "end build base") < at(seen, "start install left"), "a copy is taken of a built folder")
    assert.ok(at(seen, "end build base") < at(seen, "start build right"), "a build follows the builds it needs")
    assert.ok(at(seen, "end build left") < at(seen, "start install top"))
    for (const need of ["left", "right", "free"]) assert.ok(at(seen, `end build ${need}`) < at(seen, "start build top"))
    assert.ok(at(seen, "end build top") < at(seen, "start lint top"), "the package's own steps come after all preparation")
    assert.ok(runner.most() > 1 && runner.most() <= PREPARED_AT_ONCE, String(runner.most()))
    assert.equal(seen.filter((line) => line === "start install base").length, 1, "no folder is installed twice")
})

void test("no more installs are under way at once than the limit, however many wait for nothing", async () => {
    const folders = Array.from({ length: PREPARED_AT_ONCE + 3 }, (_, n) => `packages/free-${String(n)}`)
    const nothing = { install: [], build: [] }
    const free = plan({
        packages: [{ name: "@starci/top", dir: "packages/top", build: [...folders, "packages/top"], waits: { ...Object.fromEntries(folders.map((dir) => [dir, nothing])), "packages/top": { install: folders, build: folders } } }],
    })
    const runner = slow()
    assert.equal((await runHarnessGate("/r", free, topScripts, [], runner.run)).verdict, "green")
    assert.equal(runner.most(), PREPARED_AT_ONCE)
})

void test("a red build side by side stops what waits for it and nothing else", async () => {
    const runner = slow(["build base"])
    const gate = await runHarnessGate("/r", branched(), topScripts, [], runner.run)
    const started = runner.seen.filter((line) => line.startsWith("start ")).map((line) => line.slice("start ".length))
    assert.deepEqual(started.filter((name) => !name.endsWith("cli")).toSorted((left, right) => left.localeCompare(right)), ["build base", "build free", "install base", "install free", "install right"])
    assert.deepEqual(gate.findings.map((finding) => [finding.code, finding.path]), [["HARNESS_GATE_BUILD", "packages/base"]])
})
