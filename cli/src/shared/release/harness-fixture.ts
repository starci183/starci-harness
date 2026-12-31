// The repository the specs of the harness gate and of CI's plan judge (command/check/job.test.ts, command/release/ci-plan.test.ts, judged-run.test.ts): shaped like the
// harness, with real commits, and a runner that keeps what ran.
import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { captureGitSync } from "../git.js"
import { listPackages } from "../workspace.js"
import { affectedBy } from "./affected.js"
import type { Affected } from "./affected.js"
import type { GateStep, StepRunner } from "./check-steps.js"

export interface Repo {
    readonly root: string
    readonly write: (files: Readonly<Record<string, string>>) => void
    readonly commit: (files?: Readonly<Record<string, string>>) => string
    readonly done: () => void
}

export const manifest = (name: string, scripts: Readonly<Record<string, string>>, extra: object = {}): string => JSON.stringify({ name, version: "1.0.0", scripts, ...extra })

/** grammar; gallery, which installs grammar as a `file:` copy; heroicons, which reads neither; hfs; the CLI. */
export const harnessLike = (): Repo => {
    const root = mkdtempSync(join(tmpdir(), "starci-harness-fixture-"))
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
        "AGENTS.md": "# contexts\n",
        "packages/grammar/package.json": manifest("@starci/grammar", { build: "tsc", typecheck: "tsc --noEmit" }),
        "packages/grammar/src/tabs.ts": "export const tabs = 1\n",
        "packages/gallery/package.json": manifest("@starci/gallery", { build: "tsc", typecheck: "tsc --noEmit", test: "node --test" }, { devDependencies: { "@starci/grammar": "file:../grammar" } }),
        "packages/gallery/src/board.ts": "export const board = 1\n",
        "packages/heroicons/package.json": manifest("@starci/heroicons", { build: "tsc", test: 'node --test "src/**/*.spec.ts"' }),
        "packages/heroicons/src/index.spec.ts": "import './index.ts'\n",
        "packages/heroicons/src/index.ts": "export const icon = 1\n",
        "packages/hfs/package.json": manifest("@starci/hfs", { test: "node --test" }),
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
        },
    }
}

/** The full plan of the repository (every node), as the full gate sees it. */
export const fullPlan = (repo: Repo): Promise<Affected> => affectedBy(repo.root, undefined, undefined)

export const scriptsIn = (repo: Repo) => {
    const all = listPackages(repo.root)
    return (dir: string): Readonly<Record<string, string>> => all.find((pkg) => pkg.relativeDir === dir)?.scripts ?? {}
}

/** A runner that answers green, except the steps `red` names (`<kind> <dir>`); it keeps what it was asked to run. */
export const fakeRunner = (red: readonly string[] = []): { readonly run: StepRunner; readonly ran: string[] } => {
    const ran: string[] = []
    return {
        ran,
        run: (_root: string, step: GateStep) => {
            ran.push(`${step.kind} ${step.dir}`)
            return Promise.resolve({ ok: !red.includes(`${step.kind} ${step.dir}`), output: "" })
        },
    }
}
