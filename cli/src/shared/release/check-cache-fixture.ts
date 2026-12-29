// The repository the specs of the harness check cache judge (check-cache.test.ts, command/release/ci-plan.test.ts): shaped like the harness, with real commits, and a runner that
// keeps what ran, writes what a build writes and leaves the notes the recorder leaves.
import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { captureGitSync } from "../git.js"
import { listPackages } from "../workspace.js"
import { affectedBy } from "./affected.js"
import type { Affected } from "./affected.js"
import type { GateStep, StepOptions, StepRunner } from "./check-steps.js"
import { openGateCache, runHarnessGate } from "./harness-gate.js"
import type { GateCache, HarnessGate, LightGate } from "./harness-gate.js"

export interface Repo {
    readonly root: string
    readonly write: (files: Readonly<Record<string, string>>) => void
    readonly commit: (files?: Readonly<Record<string, string>>) => string
    readonly done: () => void
}

export const manifest = (name: string, scripts: Readonly<Record<string, string>>, extra: object = {}): string => JSON.stringify({ name, version: "1.0.0", scripts, ...extra })

/** grammar; gallery, which installs grammar as a `file:` copy; heroicons, which reads neither; hfs, whose spec reads infra/ from the root; the CLI. */
export const harnessLike = (): Repo => {
    const root = mkdtempSync(join(tmpdir(), "starci-check-cache-"))
    // The store of built files is this repository's own: a spec writes none of the machine's.
    const store = mkdtempSync(join(tmpdir(), "starci-build-store-"))
    const before = process.env.STARCI_LOCAL_ROOT
    process.env.STARCI_LOCAL_ROOT = store
    const git = (...args: string[]): string => {
        const result = captureGitSync(["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args], root)
        assert.equal(result.exitCode, 0, result.stderr)
        return result.stdout.trim()
    }
    const write = (files: Readonly<Record<string, string>>): void => {
        for (const [path, text] of Object.entries(files)) {
            mkdirSync(dirname(join(root, path)), { recursive: true })
            writeFileSync(join(root, path), text)
        }
    }
    write({
        ".gitignore": "dist/\n",
        "hfs.json": '{ "kind": "runtime" }',
        "contexts/index/main.md": "# contexts\n",
        "infra/roles.yaml": "roles: {}\n",
        "packages/grammar/package.json": manifest("@starci/grammar", { build: "tsc", typecheck: "tsc --noEmit" }),
        "packages/grammar/src/tabs.ts": "export const tabs = 1\n",
        "packages/gallery/package.json": manifest("@starci/gallery", { build: "tsc", typecheck: "tsc --noEmit", test: "node --test" }, { devDependencies: { "@starci/grammar": "file:../grammar" } }),
        "packages/gallery/src/board.ts": "export const board = 1\n",
        "packages/heroicons/package.json": manifest("@starci/heroicons", { build: "tsc", test: 'node --test "src/**/*.spec.ts"' }),
        "packages/heroicons/src/index.spec.ts": "import './index.ts'\n",
        "packages/heroicons/src/names.spec.ts": "export {}\n",
        "packages/heroicons/CHANGELOG.md": "# 1.0.0\n",
        "packages/heroicons/src/index.ts": "export const icon = 1\n",
        "packages/hfs/package.json": manifest("@starci/hfs", { test: "node --test" }),
        "packages/hfs/src/recipients.spec.mts": "const owner = new URL('../../../infra/roles.yaml', import.meta.url)\n",
        "cli/package.json": manifest("starci-harness", { build: "tsc", typecheck: "tsc --noEmit", test: "node --test" }),
        "cli/src/main.ts": "export {}\n",
    })
    git("init", "-q")
    git("add", ".")
    git("commit", "-q", "-m", "base")
    return {
        root,
        write,
        commit: (files = {}) => {
            write(files)
            git("add", "--all", ".")
            git("commit", "-q", "--allow-empty", "-m", "change")
            return git("rev-parse", "HEAD")
        },
        done: () => {
            rmSync(root, { recursive: true, force: true })
            rmSync(store, { recursive: true, force: true })
            if (before === undefined) delete process.env.STARCI_LOCAL_ROOT
            else process.env.STARCI_LOCAL_ROOT = before
        },
    }
}

/** The full plan of the repository (every node), as the full gate and the keys see it. */
export const fullPlan = (repo: Repo): Promise<Affected> => affectedBy(repo.root, undefined, undefined)

export const scriptsIn = (repo: Repo) => {
    const all = listPackages(repo.root)
    return (dir: string): Readonly<Record<string, string>> => all.find((pkg) => pkg.relativeDir === dir)?.scripts ?? {}
}

/** What the steps of the repository read, by `<kind> <dir>`, as `<kind of note> <repository path>`; a spec file's own by its path. */
const READS: Readonly<Record<string, readonly string[]>> = {
    "build packages/grammar": ["r packages/grammar/src/tabs.ts"],
    "typecheck packages/grammar": ["r packages/grammar/src/tabs.ts"],
    "build packages/gallery": ["r packages/gallery/src/board.ts", "r packages/grammar/dist/index.d.ts"],
    "typecheck packages/gallery": ["r packages/gallery/src/board.ts", "r packages/grammar/dist/index.d.ts"],
    "test packages/gallery": ["r packages/gallery/src/board.ts", "r packages/grammar/dist/index.js"],
    "build packages/heroicons": ["r packages/heroicons/src/index.ts"],
    "packages/heroicons/src/index.spec.ts": ["r packages/heroicons/src/index.spec.ts", "r packages/heroicons/src/index.ts"],
    "packages/heroicons/src/names.spec.ts": ["r packages/heroicons/src/names.spec.ts"],
    "test packages/hfs": ["r packages/hfs/src/recipients.spec.mts", "r infra/roles.yaml"],
    "build cli": ["r cli/src/main.ts"],
    "typecheck cli": ["r cli/src/main.ts"],
}

/** What a build of `dir` writes: its JavaScript carries the code without the comments, its declarations the names alone. */
export const fakeBuild = (root: string, dir: string): void => {
    const source = readdirSync(join(root, dir, "src")).filter((file) => file.endsWith(".ts") && !file.includes(".spec.")).map((file) => readFileSync(join(root, dir, "src", file), "utf8")).join("").replaceAll(/\/\/.*\n/gu, "")
    mkdirSync(join(root, dir, "dist"), { recursive: true })
    writeFileSync(join(root, dir, "dist", "index.js"), source)
    writeFileSync(join(root, dir, "dist", "index.d.ts"), source.replaceAll(/ = .*/gu, ""))
}

const SPECS: Readonly<Record<string, readonly string[]>> = { "packages/heroicons": ["packages/heroicons/src/index.spec.ts", "packages/heroicons/src/names.spec.ts"] }

/** The notes the processes of a step leave: one of the run, and one for each spec file it runs. */
const leaveNotes = (root: string, step: GateStep, { notes, specs }: StepOptions, reads: Readonly<Record<string, readonly string[]>>, unrun: readonly string[]): void => {
    if (notes === undefined) return
    const at = root.replaceAll("\\", "/")
    const write = (name: string, owner: string, lines: readonly string[]): void => {
        writeFileSync(join(notes, `${name}.reads`), [JSON.stringify({ owner, argv: [] }), ...lines.map((line) => `${line.slice(0, 1)}\t1\t${line.startsWith("c ") ? "" : `${at}/`}${line.slice(2)}`), ""].join("\n"))
    }
    write("run", "", reads[`${step.kind} ${step.dir}`] ?? [])
    if (step.kind !== "test") return
    for (const [index, spec] of (specs ?? SPECS[step.dir] ?? []).filter((each) => !unrun.includes(each)).entries()) write(`spec-${String(index)}`, `${at}/${spec}`, reads[spec] ?? [])
}

export interface FakeRun {
    readonly red?: readonly string[] | undefined
    readonly reads?: Readonly<Record<string, readonly string[]>> | undefined
    /** Whether the processes of the steps leave notes. */
    readonly silent?: boolean | undefined
    /** The spec files no process ever starts for, though the step ends green. */
    readonly unrun?: readonly string[] | undefined
    /** Called as each step starts, with its `<kind> <dir>`. */
    readonly during?: ((step: string) => void) | undefined
}

/** A runner that builds and records as the scripts would and answers green, except the steps `red` names (`<kind> <dir>`); it keeps what it was asked to run. */
export const fakeRunner = ({ red = [], reads = {}, silent = false, unrun = [], during }: FakeRun = {}): { readonly run: StepRunner; readonly ran: string[]; readonly specs: string[] } => {
    const ran: string[] = []
    const ranSpecs: string[] = []
    return {
        ran,
        specs: ranSpecs,
        run: (root: string, step: GateStep, options: StepOptions = {}) => {
            ran.push(`${step.kind} ${step.dir}`)
            during?.(`${step.kind} ${step.dir}`)
            if (step.kind === "test") ranSpecs.push(...(options.specs ?? SPECS[step.dir] ?? []))
            if (step.kind === "build") fakeBuild(root, step.dir)
            if (!silent) leaveNotes(root, step, options, { ...READS, ...reads }, unrun)
            return Promise.resolve({ ok: !red.includes(`${step.kind} ${step.dir}`), output: "" })
        },
    }
}

/** What one gate did: its steps, what it ran and what became of the records. */
export interface GateOnce {
    readonly gate: HarnessGate
    readonly ran: readonly string[]
    readonly specs: readonly string[]
    readonly written: Awaited<ReturnType<GateCache["record"]>>
    readonly forged: GateCache["forged"]
    readonly line: string
}

/** One gate over the full plan with the cache, the way `starci check` runs it: open, run, record. */
export const gateOnce = async (repo: Repo, options: FakeRun & { readonly fresh?: boolean; readonly light?: readonly LightGate[] } = {}): Promise<GateOnce> => {
    const plan = await fullPlan(repo)
    const cache = await openGateCache(repo.root, plan, false, options.fresh === true, plan.head, scriptsIn(repo))
    const runner = fakeRunner(options)
    const gate = await runHarnessGate(repo.root, plan, scriptsIn(repo), options.light ?? [], runner.run, () => undefined, cache)
    const written = await cache.record()
    return { gate, ran: runner.ran, specs: runner.specs, written, forged: cache.forged, line: cache.line }
}
