// `starci lane pull`: the side a change restarts, the overlay line, a real fast-forward of a dev checkout from
// its origin (a bare repository in a scratch folder), the refusals. Built with the CLI, run by `npm test`.
import assert from "node:assert/strict"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { Refusal } from "../../shared/errors.js"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { loadDevSettings } from "../../shared/config/machines.js"
import { captureGitSync } from "../../shared/git.js"
import { writeInstallRecord } from "../../shared/packages/local-install.js"
import { ASIDE, installPlaces, realInstallFs } from "./safe-install.js"
import type { InstallFs } from "./safe-install.js"
import { parseStackStatus, stopTargets } from "./stack-stop.js"
import type { StackProcesses, StackStop } from "./stack-stop.js"
import { PREPARE_SCRIPTS, prepareTree } from "../../shared/packages/prepare-tree.js"
import { declaredImageInputs } from "./pull-declared.js"
import { changedSides, devSync,overlayFiles, overlayLine, overlayOf, processesFor, summaryLine, syncLocal } from "./pull.js"
import type { DevSyncDeps, DevSyncRequest } from "./pull.js"
import { installRecordFile } from "../../shared/packages/dev-local.js"
import type { InstallRecord } from "../../shared/packages/dev-local.js"

const PROCESSES = { be: ["api"], fe: ["web"] }

void test("a change under be/ restarts the api, under fe/ the web, anything a process reads both, and docs nothing", () => {
    assert.deepEqual(changedSides(["be/apps/api/src/main.ts"]), ["be"])
    assert.deepEqual(changedSides(["fe/apps/web/app/page.tsx"]), ["fe"])
    assert.deepEqual(changedSides(["be/x.ts", "fe/y.tsx"]), ["be", "fe"])
    assert.deepEqual(changedSides(["package-lock.json"]), ["be", "fe"])
    assert.deepEqual(changedSides(["packages/ui/src/a.ts"]), ["be", "fe"])
    assert.deepEqual(changedSides(["README.md", ".starcistacks/concepts/orders.md", ".starcistacks/master-plan.yaml", ".starcistacks/brand/index.yaml", ".starcistacks/writing/README.md", ".starcistacks/uat/pro-page.yaml", ".starcistacks/tech-debt/slow-report.yaml", ".starcistacks/canvas/pages/home.html", ".github/workflows/ci.yml"]), [])
    assert.deepEqual(changedSides([".starcistacks/dev/self-hosted/runtime/env/api.env.tpl"]), ["be", "fe"])
    // the records beside the components and the gallery site are read by no running process of the app
    assert.deepEqual(changedSides(["fe/gallery/package.json", "fe/gallery/shared/tasks.json", "fe/apps/web/src/components/blocks/TaskList/shape.yaml", "fe/apps/web/src/app/[locale]/about/shape.json"]), [])
    assert.deepEqual(changedSides(["fe/apps/web/src/components/blocks/TaskList/index.tsx"]), ["fe"])
    assert.deepEqual(processesFor(["be"], PROCESSES), ["api"])
    assert.deepEqual(processesFor(["be", "fe"], { be: ["api", "worker"], fe: ["web"] }), ["api", "worker", "web"])
    assert.deepEqual(processesFor([], PROCESSES), [])
    // a file only a compose-built image reads (an object store's statics) restarts no side
    const imageOnly = (file: string): boolean => file.startsWith("statics/")
    assert.deepEqual(changedSides(["statics/art/a.png"], imageOnly), [])
    assert.deepEqual(changedSides(["statics/art/a.png", "fe/y.tsx"], imageOnly), ["fe"])
})

/** A dev compose with a read-only repo bind mount (`statics/` on `storage-init`, plus a config file) and a custom built sidecar (contexts/project/stacks/service-images.yaml). */
const IMAGE_STACK = "schema: starci/application-stacks\nenvironments:\n  dev/app:\n    composeFiles: [infra/compose/compose.yaml]\n"
const IMAGE_COMPOSE = "services:\n  storage-init:\n    image: ghcr.io/starci183/mc:1\n    volumes:\n      - ../../../../../statics:/statics:ro\n  cdc:\n    image: debezium:1\n    volumes:\n      - ./cdc.properties:/etc/cdc.properties:ro\n  sidecar:\n    build: ../../../../images/sidecar\n  cache:\n    image: redis\n"
const IMAGE_FILES: Record<string, string> = {
    ".starcistacks/application-stacks.yaml": IMAGE_STACK,
    ".starcistacks/dev/app/infra/compose/compose.yaml": IMAGE_COMPOSE,
    ".starcistacks/dev/app/infra/compose/cdc.properties": "name=cdc\n",
    ".starcistacks/images/sidecar/Dockerfile": "FROM scratch\n",
}

void test("dev compose inputs come from relative bind mounts and custom service build blocks, with no legacy db or storage image builds", () => {
    const inputs = declaredImageInputs((path) => IMAGE_FILES[path], "dev")
    assert.deepEqual(inputs.map((input) => `${input.service} ${input.path} ${String(input.only)}`), [
        "storage-init statics/ true",
        "cdc .starcistacks/dev/app/infra/compose/cdc.properties true",
        "sidecar .starcistacks/images/sidecar/Dockerfile true",
        "sidecar .starcistacks/images/sidecar/.dockerignore true",
        "sidecar .starcistacks/images/sidecar/ true",
    ])
    const rootBuild = declaredImageInputs((path) => (path === ".starcistacks/dev/app/infra/compose/compose.yaml" ? "services:\n  custom:\n    build:\n      context: ../../../../..\n      dockerfile: .starcistacks/images/custom/Dockerfile\n" : IMAGE_FILES[path]), "dev")
    assert.deepEqual(rootBuild.map((input) => `${input.path} ${String(input.only)}`), [".starcistacks/images/custom/Dockerfile true", ".dockerignore true", " false"])
    assert.deepEqual(declaredImageInputs(() => undefined, "dev"), [])
})

void test("the overlay is printed whether or not one is in effect, and names the files it changed", () => {
    const record = { schema: "starci/deps-install-local" as const, registry: "http://127.0.0.1:4873/", packages: [{ name: "@starci/grammar", version: "0.52.4-local.1", pins: [{ file: "fe/package.json", field: "dependencies", spec: "0.52.3" }] }] }
    assert.deepEqual(overlayOf(record), ["@starci/grammar@0.52.4-local.1"])
    assert.deepEqual(overlayFiles(record), ["fe/package.json", "package-lock.json"])
    // a pin in a subfolder package with its own lockfile (gallery/) owns that lockfile too, so the next sync never reads it as a stray change
    const gallery: InstallRecord = { ...record, packages: [...record.packages, { name: "@starci/gallery", version: "0.1.21-dev.2", pins: [{ file: "gallery/package.json", field: "devDependencies", spec: "0.1.20" }] }] }
    assert.deepEqual(overlayFiles(gallery, (file) => (file.startsWith("gallery/") ? "gallery" : "")), ["fe/package.json", "gallery/package-lock.json", "gallery/package.json", "package-lock.json"])
    assert.deepEqual(overlayOf(undefined), [])
    assert.match(overlayLine([]), /local overlay: none/u)
    assert.match(overlayLine(overlayOf(record)), /local overlay in effect: @starci\/grammar@0\.52\.4-local\.1/u)
})

const gitIn = (cwd: string, ...args: string[]): string => {
    const run = captureGitSync(["-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c", "commit.gpgsign=false", ...args], cwd)
    assert.equal(run.exitCode, 0, `git ${args.join(" ")}: ${run.stderr}`)
    return run.stdout.trim()
}

/** A bare origin with a dev branch, a dev checkout of it (node_modules present, so no npm ci runs), and a second clone that pushes to dev. */
const scratch = (t: { after: (fn: () => void) => void }): { readonly checkout: string; readonly pusher: string; readonly base: string } => {
    const base = realpathSync(mkdtempSync(join(tmpdir(), "starci-dev-sync-")))
    const before = process.env.STARCI_LOCAL_ROOT
    process.env.STARCI_LOCAL_ROOT = join(base, "state")
    t.after(() => {
        if (before === undefined) delete process.env.STARCI_LOCAL_ROOT
        else process.env.STARCI_LOCAL_ROOT = before
        rmSync(base, { recursive: true, force: true })
    })
    const origin = join(base, "origin.git")
    gitIn(base, "init", "-q", "--bare", "-b", "dev", origin)
    const pusher = join(base, "pusher")
    gitIn(base, "clone", "-q", origin, pusher)
    gitIn(pusher, "switch", "-q", "-c", "dev")
    writeFileSync(join(pusher, "package.json"), '{\n  "name": "app",\n  "dependencies": {\n    "@starci/grammar": "0.52.3"\n  }\n}\n')
    writeFileSync(join(pusher, "package-lock.json"), '{"name":"app","lockfileVersion":3,"requires":true,"packages":{"":{"name":"app"}}}\n')
    writeFileSync(join(pusher, ".gitignore"), "node_modules/\n")
    gitIn(pusher, "add", ".")
    gitIn(pusher, "commit", "-q", "-m", "start")
    gitIn(pusher, "push", "-q", "origin", "dev")
    const checkout = join(base, "checkout")
    gitIn(base, "clone", "-q", "-b", "dev", origin, checkout)
    mkdirSync(join(checkout, "node_modules"))
    return { checkout, pusher, base }
}

const request = (checkout: string, extra: Partial<DevSyncRequest> = {}): DevSyncRequest => ({ checkout, local: [], env: "dev", execute: false, restart: false, processes: PROCESSES, say: () => undefined, ...extra })

void test("a dry run fetches and plans the fast-forward and the side to restart; --execute moves the checkout and nothing else", async (t) => {
    const { checkout, pusher } = scratch(t)
    const start = gitIn(checkout, "rev-parse", "HEAD")
    mkdirSync(join(pusher, "be"), { recursive: true })
    writeFileSync(join(pusher, "be", "main.ts"), "export {}\n")
    gitIn(pusher, "add", ".")
    gitIn(pusher, "commit", "-q", "-m", "be change")
    gitIn(pusher, "push", "-q", "origin", "dev")
    const target = gitIn(pusher, "rev-parse", "HEAD")
    const dry = await devSync(request(checkout, { restart: true }))
    assert.equal(dry.data.dryRun, true)
    assert.equal(dry.data.commits, 1)
    assert.deepEqual(dry.data.sides, ["be"])
    assert.equal(dry.data.restart, "planned")
    assert.match(dry.message, /would rebuild and restart api: app stack restart --env dev --process api --execute/u)
    assert.match(dry.message, /npm ci: the lockfile did not change, skipped/u)
    assert.match(dry.message, /local overlay: none/u)
    assert.equal(gitIn(checkout, "rev-parse", "HEAD"), start, "a dry run never moves the checkout")
    const done = await devSync(request(checkout, { execute: true }))
    assert.equal(gitIn(checkout, "rev-parse", "HEAD"), target)
    assert.equal(gitIn(checkout, "status", "--porcelain", "--untracked-files=no"), "", "contexts/harness/cli/app-code.yaml: every tracked file is the commit's")
    assert.equal(done.data.restart, "skipped")
    assert.match(summaryLine(done.data), /^lane pull: moved [0-9a-f]{9} -> [0-9a-f]{9}; restart skipped; local overlay: none/u)
})

void test("a plain sync drops a recorded overlay: the committed pins come back and the record goes", async (t) => {
    const { checkout } = scratch(t)
    const pinned = readFileSync(join(checkout, "package.json"), "utf8")
    writeFileSync(join(checkout, "package.json"), pinned.replace("0.52.3", "0.52.4-local.1"))
    writeInstallRecord(checkout, { schema: "starci/deps-install-local", registry: "http://127.0.0.1:4873/", packages: [{ name: "@starci/grammar", version: "0.52.4-local.1", pins: [{ file: "package.json", field: "dependencies", spec: "0.52.3" }] }] })
    const dry = await devSync(request(checkout))
    assert.deepEqual(dry.data.overlayBefore, ["@starci/grammar@0.52.4-local.1"])
    assert.match(dry.message, /would restore the committed pins of package-lock\.json, package\.json \(drop the overlay @starci\/grammar@0\.52\.4-local\.1\)/u)
    assert.match(dry.message, /would run npm ci/u)
    assert.match(dry.message, /local overlay in effect: @starci\/grammar@0\.52\.4-local\.1/u)
    assert.deepEqual(dry.data.sides, ["be", "fe"], "an overlay that goes reinstalls both sides")
})

void test("an edit beside the overlay's pins in the same package.json is refused and stays, and so does the overlay", async (t) => {
    const { checkout } = scratch(t)
    const file = join(checkout, "package.json")
    const pinned = readFileSync(file, "utf8")
    writeInstallRecord(checkout, { schema: "starci/deps-install-local", registry: "http://127.0.0.1:4873/", packages: [{ name: "@starci/grammar", version: "0.52.4-local.1", pins: [{ file: "package.json", field: "dependencies", spec: "0.52.3" }] }] })
    const overlay = { ...(JSON.parse(pinned.replace("0.52.3", "0.52.4-local.1")) as Record<string, unknown>), description: "somebody's edit" }
    writeFileSync(file, JSON.stringify(overlay))
    const edited = readFileSync(file, "utf8")
    await assert.rejects(devSync(request(checkout, { execute: true })), { code: "LANE_PULL_DIRTY", message: /package\.json in .* holds an edit beside the pins of the local overlay .*move-edit\.yaml$/u })
    assert.equal(readFileSync(file, "utf8"), edited)
    assert.ok(existsSync(installRecordFile(checkout)))
})

void test("a tracked change that is no overlay's, and a checkout off dev, are refused before anything moves", async (t) => {
    const { checkout } = scratch(t)
    writeFileSync(join(checkout, "package.json"), "{}\n")
    await assert.rejects(devSync(request(checkout)), (error: unknown) => error instanceof Error && "code" in error && error.code === "LANE_PULL_DIRTY")
    gitIn(checkout, "checkout", "--", "package.json")
    gitIn(checkout, "switch", "-q", "-c", "feature")
    await assert.rejects(devSync(request(checkout)), (error: unknown) => error instanceof Error && "code" in error && error.code === "LANE_PULL_NOT_DEV")
})

void test("a checkout detached at origin/dev, where a landing leaves it, syncs and ends on dev tracking origin/dev", async (t) => {
    const { checkout } = scratch(t)
    const at = gitIn(checkout, "rev-parse", "HEAD")
    gitIn(checkout, "checkout", "-q", "--detach", "origin/dev")
    gitIn(checkout, "branch", "-q", "-D", "dev")
    const dry = await devSync(request(checkout))
    assert.match(dry.message, /would put .* back on dev at origin\/dev/u)
    assert.equal(gitIn(checkout, "branch", "--show-current"), "", "a dry run leaves it detached")
    await devSync(request(checkout, { execute: true }))
    assert.equal(gitIn(checkout, "branch", "--show-current"), "dev")
    assert.equal(gitIn(checkout, "rev-parse", "HEAD"), at)
    assert.equal(gitIn(checkout, "rev-parse", "--abbrev-ref", "dev@{upstream}"), "origin/dev")
})

void test("a checkout detached behind origin/dev fast-forwards onto dev", async (t) => {
    const { checkout, pusher } = scratch(t)
    gitIn(checkout, "checkout", "-q", "--detach", "HEAD")
    writeFileSync(join(pusher, "README.md"), "x\n")
    gitIn(pusher, "add", ".")
    gitIn(pusher, "commit", "-q", "-m", "docs")
    gitIn(pusher, "push", "-q", "origin", "dev")
    const target = gitIn(pusher, "rev-parse", "HEAD")
    const done = await devSync(request(checkout, { execute: true }))
    assert.equal(done.data.commits, 1)
    assert.equal(gitIn(checkout, "branch", "--show-current"), "dev")
    assert.equal(gitIn(checkout, "rev-parse", "HEAD"), target)
})

void test("a checkout detached on a commit origin/dev does not hold is refused, and nothing moves", async (t) => {
    const { checkout } = scratch(t)
    gitIn(checkout, "checkout", "-q", "--detach", "HEAD")
    writeFileSync(join(checkout, "other.txt"), "x\n")
    gitIn(checkout, "add", ".")
    gitIn(checkout, "commit", "-q", "-m", "unrelated")
    const head = gitIn(checkout, "rev-parse", "HEAD")
    await assert.rejects(devSync(request(checkout, { execute: true })), (error: unknown) => error instanceof Error && "code" in error && error.code === "LANE_PULL_NOT_DEV" && error.message.includes("detached HEAD"))
    assert.equal(gitIn(checkout, "rev-parse", "HEAD"), head)
    assert.equal(gitIn(checkout, "branch", "--show-current"), "")
})

void test("the lane pull after a landing is off by default and debounced over 120 s", () => {
    const settings = loadDevSettings(join(tmpdir(), "no-such-starci-settings.yaml")).devSync
    assert.equal(settings.afterLand, false)
    assert.equal(settings.debounceSeconds, 120)
})

void test("a damaged settings file is refused naming it", () => {
    const base = mkdtempSync(join(tmpdir(), "starci-settings-"))
    try {
        const file = join(base, "settings.yaml")
        writeFileSync(file, "schema: starci/machines\ndevSync:\n  afterLand: \"yes\"\n")
        assert.throws(() => loadDevSettings(file), (error: unknown) => error instanceof Error && "code" in error && error.code === "MACHINES_INVALID" && error.message.includes("devSync.afterLand"))
        writeFileSync(file, "schema: starci/machines\ndevSync:\n  afterLand: true\n  debounceSeconds: 5\n")
        assert.equal(loadDevSettings(file).devSync.debounceSeconds, 5)
        assert.deepEqual(loadDevSettings(file).devSync.processes, PROCESSES)
    } finally {
        rmSync(base, { recursive: true, force: true })
    }
})

/** A lockfile change pushed to dev (and `manifest`, when given), so the next sync installs; the checkout's node_modules holds an `old` marker. */
const lockfileMoved = (pusher: string, checkout: string, manifest?: Record<string, unknown>): void => {
    writeFileSync(join(pusher, "package-lock.json"), '{"name":"app","lockfileVersion":3,"requires":true,"packages":{"":{"name":"app","version":"1.0.1"}}}\n')
    if (manifest !== undefined) writeFileSync(join(pusher, "package.json"), `${JSON.stringify(manifest, null, 2)}\n`)
    gitIn(pusher, "add", ".")
    gitIn(pusher, "commit", "-q", "-m", "lockfile")
    gitIn(pusher, "push", "-q", "origin", "dev")
    writeFileSync(join(checkout, "node_modules", "old"), "the previous install\n")
}

const RUNNING: StackProcesses = { api: { pid: 101, startedAt: "2026-11-21T08:00:00.000Z" }, web: { pid: 102, startedAt: "2026-11-21T08:00:01.000Z" } }

/** Fake seams that log every step in order. The fs is the real one with each rename logged; the first `refuseRenames` moves aside refuse with EPERM. */
const fakeDeps = (log: string[], extra: Partial<DevSyncDeps> & { readonly refuseRenames?: number } = {}): DevSyncDeps => {
    let refusals = extra.refuseRenames ?? 0
    const fs: InstallFs = {
        ...realInstallFs,
        rename: (from, to) => {
            if (refusals > 0 && to.endsWith(ASIDE)) {
                refusals -= 1
                log.push("rename refused")
                throw Object.assign(new Error("EPERM: operation not permitted, rename lightningcss.win32-x64-msvc.node"), { code: "EPERM" })
            }
            log.push(`rename ${from.endsWith(ASIDE) && !to.includes(".starci-trash") ? "back" : to.endsWith(ASIDE) ? "aside" : "trash"}`)
            renameSync(from, to)
        },
    }
    const seams: Partial<DevSyncDeps> = { ...extra }
    Reflect.deleteProperty(seams, "refuseRenames")
    return {
        stackProcesses: () => {
            log.push("status")
            return Promise.resolve(RUNNING)
        },
        stop: (processes): Promise<StackStop> => {
            log.push(`stop ${Object.keys(processes).join(",")}`)
            return Promise.resolve({ stopped: Object.keys(processes), alive: [] })
        },
        npmCi: (root) => {
            log.push(`npm ci (node_modules ${existsSync(join(root, "node_modules")) ? "present" : "moved aside"})`)
            mkdirSync(join(root, "node_modules"), { recursive: true })
            writeFileSync(join(root, "node_modules", "new"), "the new install\n")
            return Promise.resolve()
        },
        prepare: () => {
            log.push("prepare")
            return Promise.resolve(undefined)
        },
        fs,
        pause: () => {
            log.push("pause")
            return Promise.resolve()
        },
        appRun: (_root, args) => {
            log.push(`restart ${args[args.indexOf("--process") + 1] ?? ""}`)
            return Promise.resolve({ exitCode: 0, stdout: "", stderr: "", timedOut: false })
        },
        ...seams,
    }
}

const refused = (code: string, text = "") => (error: unknown): boolean => error instanceof Error && "code" in error && error.code === code && error.message.includes(text)

void test("an install stops the recorded dev stack processes first, moves node_modules aside, installs, then restarts them", async (t) => {
    const { checkout, pusher } = scratch(t)
    lockfileMoved(pusher, checkout)
    const log: string[] = []
    const done = await devSync(request(checkout, { execute: true, restart: true }), fakeDeps(log))
    assert.deepEqual(log, ["status", "stop api,web", "rename aside", "npm ci (node_modules moved aside)", "rename trash", "prepare", "restart api,web"])
    assert.deepEqual(done.data.stopped, ["api", "web"])
    assert.equal(done.data.restart, "done")
    assert.ok(existsSync(join(checkout, "node_modules", "new")))
    assert.equal(existsSync(join(checkout, "node_modules", "old")), false, "the old copy goes once the new one is in place")
    assert.equal(existsSync(join(checkout, `node_modules${ASIDE}`)), false)
})

void test("--no-restart still brings back what the install stopped; a sync that installs nothing stops nothing", async (t) => {
    const { checkout, pusher } = scratch(t)
    lockfileMoved(pusher, checkout)
    const log: string[] = []
    const done = await devSync(request(checkout, { execute: true, restart: false }), fakeDeps(log))
    assert.equal(log.at(-1), "restart api,web")
    assert.deepEqual(done.data.restarted, ["api", "web"])
    const again: string[] = []
    const quiet = await devSync(request(checkout, { execute: true, restart: false }), fakeDeps(again))
    assert.deepEqual(again, [], "nothing moved, nothing installed: the stack is left as it is")
    assert.equal(quiet.data.installed, false)
})

void test("a failed npm ci puts the previous node_modules back whole, removes what it wrote, keeps the previous commit, and restarts the stopped processes on it", async (t) => {
    const { checkout, pusher } = scratch(t)
    const start = gitIn(checkout, "rev-parse", "HEAD")
    lockfileMoved(pusher, checkout)
    const log: string[] = []
    const failing = fakeDeps(log, {
        npmCi: (root) => {
            log.push("npm ci fails halfway")
            mkdirSync(join(root, "node_modules"), { recursive: true })
            writeFileSync(join(root, "node_modules", "half"), "")
            return Promise.reject(new Error("npm ci: EPERM: operation not permitted, unlink lightningcss.win32-x64-msvc.node"))
        },
    })
    await assert.rejects(devSync(request(checkout, { execute: true, restart: true }), failing), (error: Error) => error.message.includes("EPERM") && /^the install failed, so .* stays on [0-9a-f]{9} with the install it had/u.test(error.message) && error.message.includes(`stays on ${start.slice(0, 9)}`))
    assert.equal(gitIn(checkout, "rev-parse", "HEAD"), start, "new code never runs on the old install: the checkout keeps its commit")
    assert.equal(gitIn(checkout, "status", "--porcelain", "--untracked-files=no"), "")
    assert.ok(existsSync(join(checkout, "node_modules", "old")), "the previous install is back")
    assert.equal(existsSync(join(checkout, "node_modules", "half")), false)
    assert.equal(existsSync(join(checkout, `node_modules${ASIDE}`)), false)
    assert.deepEqual(log, ["status", "stop api,web", "rename aside", "npm ci fails halfway", "rename back", "restart api,web"])
})

void test("a node_modules still held after the stop gets one retry, then refuses LANE_PULL_BUSY with nothing installed or deleted", async (t) => {
    const { checkout, pusher } = scratch(t)
    lockfileMoved(pusher, checkout)
    const once: string[] = []
    await devSync(request(checkout, { execute: true }), fakeDeps(once, { refuseRenames: 1 }))
    assert.deepEqual(once.slice(2, 5), ["rename refused", "pause", "rename aside"])
    const { checkout: held, pusher: other } = scratch(t)
    lockfileMoved(other, held)
    const log: string[] = []
    await assert.rejects(devSync(request(held, { execute: true }), fakeDeps(log, { refuseRenames: 2 })), refused("LANE_PULL_BUSY", "Nothing was installed or deleted"))
    assert.equal(log.some((line) => line.startsWith("npm ci")), false)
    assert.ok(existsSync(join(held, "node_modules", "old")))
})

void test("a dev stack that cannot be stopped, or read, refuses LANE_PULL_STOP before the checkout moves or anything installs", async (t) => {
    const { checkout, pusher } = scratch(t)
    lockfileMoved(pusher, checkout)
    const start = gitIn(checkout, "rev-parse", "HEAD")
    const log: string[] = []
    const stuck = fakeDeps(log, { stop: () => Promise.resolve({ stopped: ["api"], alive: ["web (pid 102)"] }) })
    await assert.rejects(devSync(request(checkout, { execute: true }), stuck), refused("LANE_PULL_STOP", "web (pid 102)"))
    const unread = fakeDeps(log, { stackProcesses: () => Promise.resolve("STACK_USAGE: no such env") })
    await assert.rejects(devSync(request(checkout, { execute: true }), unread), refused("LANE_PULL_STOP", "STACK_USAGE"))
    assert.equal(log.some((line) => line.startsWith("npm ci") || line.startsWith("rename")), false)
    assert.equal(gitIn(checkout, "rev-parse", "HEAD"), start)
})

void test("a copy an interrupted sync left aside is the last whole install: the next sync moves it back and installs again", async (t) => {
    const { checkout } = scratch(t)
    mkdirSync(join(checkout, `node_modules${ASIDE}`))
    writeFileSync(join(checkout, `node_modules${ASIDE}`, "old"), "")
    writeFileSync(join(checkout, "node_modules", "half"), "")
    const dry = await devSync(request(checkout), fakeDeps([]))
    assert.match(dry.message, /would move back the copy an earlier sync left aside/u)
    assert.match(dry.message, /would run npm ci/u)
    const log: string[] = []
    await devSync(request(checkout, { execute: true }), fakeDeps(log))
    assert.deepEqual(log.slice(0, 4), ["status", "stop api,web", "rename back", "rename aside"])
    assert.ok(existsSync(join(checkout, "node_modules", "new")))
    assert.equal(existsSync(join(checkout, `node_modules${ASIDE}`)), false)
})

void test("the places an install replaces are the root node_modules and each workspace's: all move aside, and all come back on failure", async (t) => {
    const { checkout, pusher } = scratch(t)
    assert.deepEqual(installPlaces(checkout), [join(checkout, "node_modules")])
    const manifest = JSON.parse(readFileSync(join(pusher, "package.json"), "utf8")) as Record<string, unknown>
    lockfileMoved(pusher, checkout, { ...manifest, workspaces: ["fe/apps/*", "packages/**"] })
    mkdirSync(join(checkout, "fe", "apps", "web", "node_modules"), { recursive: true })
    writeFileSync(join(checkout, "fe", "apps", "web", "node_modules", "old"), "")
    const log: string[] = []
    await assert.rejects(devSync(request(checkout, { execute: true }), fakeDeps(log, { npmCi: () => Promise.reject(new Error("npm ci failed")) })), /npm ci failed/u)
    assert.deepEqual(installPlaces(checkout), [join(checkout, "node_modules")], "the checkout is back on its commit, whose manifest names no workspace yet")
    assert.deepEqual(log.filter((line) => line.startsWith("rename")), ["rename aside", "rename aside", "rename back", "rename back"])
    assert.ok(existsSync(join(checkout, "node_modules", "old")))
    assert.ok(existsSync(join(checkout, "fe", "apps", "web", "node_modules", "old")))
})

void test("a new workspace package is built (the app's codegen and build:modules) after the install and before the restart; a code-only change builds without installing", async (t) => {
    const { checkout, pusher } = scratch(t)
    // The commit that adds a workspace package whose main is its dist: the lockfile moves with it.
    mkdirSync(join(pusher, "packages", "nivo-icons"), { recursive: true })
    writeFileSync(join(pusher, "packages", "nivo-icons", "package.json"), '{"name":"@starci/nivo-icons","main":"./dist/index.js"}\n')
    lockfileMoved(pusher, checkout)
    const dry = await devSync(request(checkout, { restart: true }), fakeDeps([]))
    assert.match(dry.message, /would run the app's codegen and build:modules \(each one it declares\) before the restart/u)
    const log: string[] = []
    await devSync(request(checkout, { execute: true, restart: true }), fakeDeps(log))
    assert.deepEqual(log.slice(-3), ["rename trash", "prepare", "restart api,web"], "built after the install, before the web restarts on it")
    assert.equal(gitIn(checkout, "status", "--porcelain", "--untracked-files=no"), "", "an install and a build without an overlay change no tracked file")
    writeFileSync(join(pusher, "packages", "nivo-icons", "index.ts"), "export const icon = 1\n")
    gitIn(pusher, "add", ".")
    gitIn(pusher, "commit", "-q", "-m", "icon source")
    gitIn(pusher, "push", "-q", "origin", "dev")
    const code: string[] = []
    await devSync(request(checkout, { execute: true, restart: true }), fakeDeps(code))
    assert.deepEqual(code, ["prepare", "restart api,web"], "a package's source moved without the lockfile: no install, still built before the restart")
})

void test("a build of the workspace packages that fails restarts the stopped processes and refuses LANE_PULL_BUILD with its output", async (t) => {
    const { checkout, pusher } = scratch(t)
    lockfileMoved(pusher, checkout)
    const log: string[] = []
    const failing = fakeDeps(log, {
        prepare: () => {
            log.push("prepare fails")
            return Promise.resolve({ command: "npm run build:modules", exitCode: 2, output: "packages/nivo-icons: error TS2307: Cannot find module './glyphs'" })
        },
    })
    await assert.rejects(devSync(request(checkout, { execute: true, restart: true }), failing), refused("LANE_PULL_BUILD", "npm run build:modules exited 2"))
    assert.deepEqual(log, ["status", "stop api,web", "rename aside", "npm ci (node_modules moved aside)", "rename trash", "prepare fails", "restart api,web"], "the processes stopped for the install come back")
    assert.ok(existsSync(join(checkout, "node_modules", "new")), "the install itself stands: only the build failed")
    // The checkout no longer moves, yet the next sync builds again and restarts both sides once the build passes.
    const dry = await devSync(request(checkout, { restart: true }), fakeDeps([]))
    assert.match(dry.message, /the last sync could not build the workspace packages/u)
    await assert.rejects(devSync(request(checkout, { execute: true, restart: true }), fakeDeps([], { prepare: failing.prepare })), refused("LANE_PULL_BUILD", "Cannot find module './glyphs'"))
    const fixed: string[] = []
    const done = await devSync(request(checkout, { execute: true, restart: true }), fakeDeps(fixed))
    assert.deepEqual(fixed, ["prepare", "restart api,web"])
    assert.equal(done.data.restart, "done")
    const quiet: string[] = []
    await devSync(request(checkout, { execute: true, restart: true }), fakeDeps(quiet))
    assert.deepEqual(quiet, [], "a passing build clears the mark: nothing moved, nothing runs")
})

/** Pushes a new migration file (and, with `lockfile`, a lockfile change) to dev. */
const migrationPushed = (pusher: string, name: string): void => {
    mkdirSync(join(pusher, "db", "migrations"), { recursive: true })
    writeFileSync(join(pusher, "db", "migrations", name), "alter table webhooks add column expires_at timestamptz;\n")
    gitIn(pusher, "add", ".")
    gitIn(pusher, "commit", "-q", "-m", name)
    gitIn(pusher, "push", "-q", "origin", "dev")
}

/** Fake seams whose appRun logs `up` for `app stack up` and fails it while `failUp` holds. */
const migratingDeps = (log: string[], failUp: { now: boolean }): DevSyncDeps => fakeDeps(log, {
    appRun: (_root, args) => {
        if (args.includes("up")) {
            log.push(failUp.now ? "up fails" : "up")
            return Promise.resolve({ exitCode: failUp.now ? 1 : 0, stdout: failUp.now ? "STACK_LOCAL_MIGRATE: starci app db migrate exited 1: column card_figures already exists" : "migrate: applied, receipt abc", stderr: "", timedOut: false })
        }
        log.push(`restart ${args[args.indexOf("--process") + 1] ?? ""}`)
        return Promise.resolve({ exitCode: 0, stdout: "", stderr: "", timedOut: false })
    },
})

void test("new migrations are applied by the stack's migrate step (app stack up) after the build and before the api restarts on the code that needs them", async (t) => {
    const { checkout, pusher } = scratch(t)
    migrationPushed(pusher, "20261122090000_webhook_expiry.sql")
    const dry = await devSync(request(checkout, { restart: true }), fakeDeps([]))
    assert.match(dry.message, /would bring the dev stack up before the restart \(1 migration file\(s\) changed\): app stack up --env dev --execute/u)
    const log: string[] = []
    const done = await devSync(request(checkout, { execute: true, restart: true }), migratingDeps(log, { now: false }))
    assert.deepEqual(log, ["prepare", "up", "restart api,web"])
    assert.equal(done.data.migrated, true)
    // With an install, the processes stopped for it are started again by stack up on the new code: not restarted twice.
    const { checkout: other, pusher: second } = scratch(t)
    migrationPushed(second, "20261122100000_card_figures.sql")
    lockfileMoved(second, other)
    const installed: string[] = []
    const both = await devSync(request(other, { execute: true, restart: true }), migratingDeps(installed, { now: false }))
    assert.deepEqual(installed.slice(-3), ["rename trash", "prepare", "up"])
    assert.deepEqual(both.data.restarted, ["api", "web"])
    assert.equal(both.data.restart, "done")
})

void test("new statics mounted by storage-init bring the stack up and restart no api or web", async (t) => {
    const { checkout, pusher } = scratch(t)
    for (const [path, text] of Object.entries(IMAGE_FILES)) {
        mkdirSync(join(pusher, path, ".."), { recursive: true })
        writeFileSync(join(pusher, path), text)
    }
    gitIn(pusher, "add", ".")
    gitIn(pusher, "commit", "-q", "-m", "the stack declares its images")
    gitIn(pusher, "push", "-q", "origin", "dev")
    const declared = await devSync(request(checkout, { execute: true, restart: true }), migratingDeps([], { now: false }))
    assert.deepEqual(declared.data.images, ["cdc", "sidecar"], "the commit that adds the build files rebuilds the services whose Dockerfiles it adds")
    mkdirSync(join(pusher, "statics", "art"), { recursive: true })
    writeFileSync(join(pusher, "statics", "art", "a.png"), "png\n")
    writeFileSync(join(pusher, "statics", "art", "b.png"), "png\n")
    gitIn(pusher, "add", ".")
    gitIn(pusher, "commit", "-q", "-m", "two statics")
    gitIn(pusher, "push", "-q", "origin", "dev")
    const dry = await devSync(request(checkout, { restart: true }), fakeDeps([]))
    assert.deepEqual(dry.data.sides, [])
    assert.match(dry.message, /would bring the dev stack up before the restart \(the image of storage-init is built from 2 changed file\(s\)\): app stack up --env dev --execute/u)
    assert.match(dry.message, /restart: nothing a running process reads changed/u)
    const log: string[] = []
    const done = await devSync(request(checkout, { execute: true, restart: true }), migratingDeps(log, { now: false }))
    assert.deepEqual(log, ["up"], "stack up runs storage-init; no prepare, no api or web restart")
    assert.deepEqual(done.data.images, ["storage-init"])
    assert.equal(done.data.migrated, false)
    assert.equal(done.data.restart, "none")
    // a failed stack up is retried by the next sync though nothing moved
    writeFileSync(join(pusher, "statics", "art", "c.png"), "png\n")
    gitIn(pusher, "add", ".")
    gitIn(pusher, "commit", "-q", "-m", "a third")
    gitIn(pusher, "push", "-q", "origin", "dev")
    const failed: string[] = []
    await assert.rejects(devSync(request(checkout, { execute: true, restart: true }), migratingDeps(failed, { now: true })), refused("LANE_PULL_MIGRATE", "the image of storage-init is not rebuilt"))
    const again: string[] = []
    await devSync(request(checkout, { execute: true, restart: true }), migratingDeps(again, { now: false }))
    assert.deepEqual(again, ["prepare", "up", "restart api,web"], "the mark brings the stack up again")
})

void test("a failed migration refuses LANE_PULL_MIGRATE, restarts nothing new, and the next sync migrates again though nothing moved", async (t) => {
    const { checkout, pusher } = scratch(t)
    migrationPushed(pusher, "20261122130000_card_figures.sql")
    const failUp = { now: true }
    const log: string[] = []
    await assert.rejects(devSync(request(checkout, { execute: true, restart: true }), migratingDeps(log, failUp)), refused("LANE_PULL_MIGRATE", "column card_figures already exists"))
    assert.deepEqual(log, ["prepare", "up fails"], "no process restarts on code whose migration failed")
    const dry = await devSync(request(checkout, { restart: true }), fakeDeps([]))
    assert.match(dry.message, /the last sync's stack up failed/u)
    failUp.now = false
    const again: string[] = []
    const done = await devSync(request(checkout, { execute: true, restart: true }), migratingDeps(again, failUp))
    assert.deepEqual(again, ["prepare", "up", "restart api,web"], "nothing moved, yet the migration runs again and the api restarts on the code that needs it")
    assert.equal(done.data.migrated, true)
    const quiet: string[] = []
    await devSync(request(checkout, { execute: true, restart: true }), migratingDeps(quiet, failUp))
    assert.deepEqual(quiet, [], "a migration that passed clears the mark")
})

void test("prepareTree runs codegen then build:modules and stops at the first that fails, quoting its output", async () => {
    const ran: string[] = []
    const runner = (exits: Record<string, number>) => (_root: string, script: string) => {
        ran.push(script)
        return Promise.resolve({ exitCode: exits[script] ?? 0, stdout: `${script} out`, stderr: exits[script] === undefined ? "" : "Module not found: Can't resolve '@starci/nivo-icons'", timedOut: false })
    }
    const green = await prepareTree("/app", "spec", PREPARE_SCRIPTS, runner({}))
    assert.deepEqual(green.ran, ["codegen", "build:modules"])
    assert.equal(green.failure, undefined)
    ran.length = 0
    const red = await prepareTree("/app", "spec", PREPARE_SCRIPTS, runner({ codegen: 1 }))
    assert.deepEqual(ran, ["codegen"], "build:modules never runs on a failed codegen")
    assert.deepEqual(red.failure, { command: "npm run codegen", exitCode: 1, output: "codegen out\nModule not found: Can't resolve '@starci/nivo-icons'" })
})

void test("the stack's processes are read from the pinned CLI's status envelope, and a stop takes each recorded process with its children only", () => {
    const envelope = JSON.stringify({ schema: "starci/app-stack", ok: false, data: { verb: "stack", exitCode: 1, output: { verb: "status", ok: false, processes: { web: { pid: 7, startedAt: "2026-11-21T08:00:00.000Z", port: 3000, command: "npm run start" } } } } })
    assert.deepEqual(parseStackStatus(envelope), { web: { pid: 7, startedAt: "2026-11-21T08:00:00.000Z", command: "npm run start" } })
    assert.equal(parseStackStatus(JSON.stringify({ schema: "starci/refusal", ok: false, code: "STACK_USAGE", message: "no env" })), "STACK_USAGE: no env")
    assert.equal(parseStackStatus("not json"), "it printed no json (not json)")
    const at = Date.parse("2026-11-21T08:00:00.000Z")
    const row = (pid: number, ppid: number, startedMs: number | null): Parameters<typeof stopTargets>[1][number] => ({ pid, ppid, name: "node.exe", workingSetMb: 1, commandLine: "node", cpuMs: null, startedMs, cwd: null })
    const table = [row(7, 1, at + 500), row(8, 7, at + 2_000), row(9, 8, at + 3_000), row(10, 7, at - 3_600_000), row(20, 1, at + 9_999_999)]
    const targets = stopTargets({ web: { pid: 7, startedAt: "2026-11-21T08:00:00.000Z" }, api: { pid: 20, startedAt: "2026-11-21T08:00:00.000Z" }, gone: { pid: 30, startedAt: "2026-11-21T08:00:00.000Z" } }, table)
    assert.deepEqual(targets.running, ["web"], "a reused pid (20) and a gone one (30) are not the stack's")
    assert.deepEqual([...targets.pids].toSorted((left, right) => left - right), [7, 8, 9], "a child older than its parent (10) is a stranger")
})

void test("a sync with no --local keeps this machine's standing overlay (devSync.local); naming packages overrides it; an empty setting means npm", () => {
    assert.deepEqual(syncLocal([], { local: ["grammar@0.55.0-content.4"] }), ["grammar@0.55.0-content.4"])
    assert.deepEqual(syncLocal(["@starci/hfs@6.18.0-local.1"], { local: ["grammar@0.55.0-content.4"] }), ["@starci/hfs@6.18.0-local.1"])
    assert.deepEqual(syncLocal([], { local: [] }), [])
})

void test("a sync that asks for the overlay already installed leaves the running web alone: nothing restored, installed, stopped or restarted", async (t) => {
    const { checkout, pusher } = scratch(t)
    const pinned = readFileSync(join(checkout, "package.json"), "utf8")
    writeFileSync(join(checkout, "package.json"), pinned.replace("0.52.3", "0.57.1-dev.1"))
    writeInstallRecord(checkout, { schema: "starci/deps-install-local", registry: "http://127.0.0.1:4873/", packages: [{ name: "@starci/grammar", version: "0.57.1-dev.1", pins: [{ file: "package.json", field: "dependencies", spec: "0.52.3" }] }] })
    const log: string[] = []
    const same = await devSync(request(checkout, { execute: true, restart: true, local: ["@starci/grammar@0.57.1-dev.1"] }), fakeDeps(log))
    assert.deepEqual(log, [], "no stop, no install, no prepare, no restart")
    assert.equal(same.data.restart, "none")
    assert.deepEqual(same.data.overlay, ["@starci/grammar@0.57.1-dev.1"], "the overlay stays in effect")
    assert.match(same.message, /the local overlay is already installed \(@starci\/grammar@0\.57\.1-dev\.1\): nothing restored, reinstalled or restarted for it/u)
    assert.match(readFileSync(join(checkout, "package.json"), "utf8"), /0\.57\.1-dev\.1/u, "the overlay pin is kept")
    // a code change under be/ alone restarts the api only; the web keeps running
    mkdirSync(join(pusher, "be"), { recursive: true })
    writeFileSync(join(pusher, "be", "main.ts"), "export {}\n")
    gitIn(pusher, "add", ".")
    gitIn(pusher, "commit", "-q", "-m", "be change")
    gitIn(pusher, "push", "-q", "origin", "dev")
    const api: string[] = []
    const be = await devSync(request(checkout, { execute: true, restart: true, local: ["@starci/grammar@0.57.1-dev.1"] }), fakeDeps(api))
    assert.deepEqual(api, ["prepare", "restart api"])
    assert.deepEqual(be.data.restarted, ["api"])
    // a new version of the overlay is a change the web consumes: restored, installed and both sides restarted, as before
    const dry = await devSync(request(checkout, { local: ["@starci/grammar@0.57.2-dev.1"] }))
    assert.match(dry.message, /would restore the committed pins of package-lock\.json, package\.json/u)
    assert.deepEqual(dry.data.sides, ["be", "fe"])
})

void test("with the staging seam the new tree is installed and built before the stop, and only the swap and the restart happen after it", async (t) => {
    const { checkout, pusher, base } = scratch(t)
    lockfileMoved(pusher, checkout)
    const log: string[] = []
    const staging = join(base, ".checkout.starci-next")
    const stage: NonNullable<DevSyncDeps["stage"]> = {
        tree: (_root, to) => {
            log.push(`stage ${to.slice(0, 7)}`)
            mkdirSync(staging, { recursive: true })
            return Promise.resolve(staging)
        },
        outputs: () => Promise.resolve(["node_modules"]),
        tracked: () => Promise.resolve([]),
        swap: () => {
            log.push("swap")
            return Promise.resolve({ moved: ["node_modules"], copied: [], relinked: 0, aside: [] })
        },
    }
    const target = gitIn(pusher, "rev-parse", "HEAD")
    const done = await devSync(request(checkout, { execute: true, restart: true }), fakeDeps(log, { stage }))
    assert.deepEqual(log, [`stage ${target.slice(0, 7)}`, "npm ci (node_modules moved aside)", "prepare", "status", "stop api,web", "swap", "restart api,web"])
    assert.equal(done.data.restart, "done")
    assert.equal(gitIn(checkout, "rev-parse", "HEAD"), target)
    // A staged build that fails stops nothing and moves nothing: the stack keeps serving the old tree.
    writeFileSync(join(pusher, "package-lock.json"), '{"name":"app","lockfileVersion":3,"requires":true,"packages":{"":{"name":"app","version":"1.0.2"}}}\n')
    gitIn(pusher, "add", ".")
    gitIn(pusher, "commit", "-q", "-m", "lockfile again")
    gitIn(pusher, "push", "-q", "origin", "dev")
    const failed: string[] = []
    const before = gitIn(checkout, "rev-parse", "HEAD")
    await assert.rejects(devSync(request(checkout, { execute: true, restart: true }), fakeDeps(failed, { stage, prepare: () => Promise.resolve({ command: "npm run codegen", exitCode: 1, output: "boom" }) })), refused("LANE_PULL_BUILD", "nothing was stopped"))
    assert.equal(failed.some((line) => line.startsWith("stop") || line === "swap"), false)
    assert.equal(gitIn(checkout, "rev-parse", "HEAD"), before)
})

void test("a swap that fails keeps the previous commit with the install put back; the next sync, from there, installs and swaps the new tree whole", async (t) => {
    const { checkout, pusher, base } = scratch(t)
    const start = gitIn(checkout, "rev-parse", "HEAD")
    lockfileMoved(pusher, checkout)
    const log: string[] = []
    const staging = join(base, ".checkout.starci-next")
    let refuse = true
    const stage: NonNullable<DevSyncDeps["stage"]> = {
        tree: () => {
            log.push("stage")
            mkdirSync(staging, { recursive: true })
            return Promise.resolve(staging)
        },
        outputs: () => Promise.resolve(["node_modules"]),
        tracked: () => Promise.resolve([]),
        swap: () => {
            log.push("swap")
            if (!refuse) return Promise.resolve({ moved: ["node_modules"], copied: [], relinked: 0, aside: [] })
            refuse = false
            return Promise.reject(new Refusal("LANE_PULL_SWAP", "the staged build could not be moved: ENOENT"))
        },
    }
    const target = gitIn(pusher, "rev-parse", "HEAD")
    await assert.rejects(devSync(request(checkout, { execute: true, restart: true }), fakeDeps(log, { stage })), (error: { code?: string; message?: string }) => error.code === "LANE_PULL_SWAP" && (error.message ?? "").includes(`stays on ${start.slice(0, 9)}`))
    assert.equal(gitIn(checkout, "rev-parse", "HEAD"), start, "the checkout keeps its previous commit, the one its put-back install belongs to")
    assert.equal(log.at(-1), "restart api,web", "the stopped processes come back on the previous code")
    const mark = gitIn(checkout, "rev-parse", "--path-format=absolute", "--git-path", "starci-dev-sync-unswapped")
    assert.equal(existsSync(mark), false, "nothing new is half applied, so nothing is marked")
    const first = log.length
    const done = await devSync(request(checkout, { execute: true, restart: true }), fakeDeps(log, { stage }))
    const again = log.slice(first)
    assert.ok(again.includes("stage") && again.includes("swap"), `the retry stages and swaps again: ${again.join(", ")}`)
    assert.equal(done.data.installed, true)
    assert.equal(gitIn(checkout, "rev-parse", "HEAD"), target)
})

void test("a swap refused under a recorded overlay puts the overlay's pins and record back with the commit, so they match the install put back", async (t) => {
    const { checkout, pusher, base } = scratch(t)
    const start = gitIn(checkout, "rev-parse", "HEAD")
    const pinned = readFileSync(join(checkout, "package.json"), "utf8")
    writeFileSync(join(checkout, "package.json"), pinned.replace("0.52.3", "0.52.4-local.1"))
    writeInstallRecord(checkout, { schema: "starci/deps-install-local", registry: "http://127.0.0.1:4873/", packages: [{ name: "@starci/grammar", version: "0.52.4-local.1", pins: [{ file: "package.json", field: "dependencies", spec: "0.52.3" }] }] })
    lockfileMoved(pusher, checkout)
    const staging = join(base, ".checkout.starci-next")
    const stage: NonNullable<DevSyncDeps["stage"]> = {
        tree: () => {
            mkdirSync(staging, { recursive: true })
            return Promise.resolve(staging)
        },
        outputs: () => Promise.resolve(["node_modules"]),
        tracked: () => Promise.resolve([]),
        swap: () => Promise.reject(new Refusal("LANE_PULL_SWAP", "the staged build could not be moved: EBUSY")),
    }
    await assert.rejects(devSync(request(checkout, { execute: true, restart: true }), fakeDeps([], { stage })), refused("LANE_PULL_SWAP", "and its overlay @starci/grammar@0.52.4-local.1"))
    assert.equal(gitIn(checkout, "rev-parse", "HEAD"), start)
    assert.match(readFileSync(join(checkout, "package.json"), "utf8"), /0\.52\.4-local\.1/u, "the overlay pin is back with the overlay install")
    const dry = await devSync(request(checkout))
    assert.deepEqual(dry.data.overlayBefore, ["@starci/grammar@0.52.4-local.1"], "the record is back")
})

void test("the swap takes every manifest and lockfile the previous overlay had changed from the staging tree too, so the pins match the swapped install", async (t) => {
    const { checkout, pusher, base } = scratch(t)
    const pinned = readFileSync(join(checkout, "package.json"), "utf8")
    writeFileSync(join(checkout, "package.json"), pinned.replace("0.52.3", "0.52.4-local.1"))
    writeInstallRecord(checkout, { schema: "starci/deps-install-local", registry: "http://127.0.0.1:4873/", packages: [{ name: "@starci/grammar", version: "0.52.4-local.1", pins: [{ file: "package.json", field: "dependencies", spec: "0.52.3" }] }] })
    lockfileMoved(pusher, checkout)
    const staging = join(base, ".checkout.starci-next")
    let copied: readonly string[] = []
    const stage: NonNullable<DevSyncDeps["stage"]> = {
        tree: () => {
            mkdirSync(staging, { recursive: true })
            writeFileSync(join(staging, "package.json"), pinned)
            writeFileSync(join(staging, "package-lock.json"), "{}\n")
            return Promise.resolve(staging)
        },
        outputs: () => Promise.resolve(["node_modules"]),
        tracked: () => Promise.resolve([]),
        swap: (_staging, _root, _outputs, tracked) => {
            copied = tracked
            return Promise.resolve({ moved: ["node_modules"], copied: tracked, relinked: 0, aside: [] })
        },
    }
    const done = await devSync(request(checkout, { execute: true, restart: true }), fakeDeps([], { stage }))
    assert.deepEqual(copied, ["package-lock.json", "package.json"])
    assert.deepEqual(done.data.overlay, [], "no overlay asked for: none recorded, and the committed pins stand")
    assert.match(readFileSync(join(checkout, "package.json"), "utf8"), /"0\.52\.3"/u)
})

void test("a failed swap's mark ends a kept overlay: the next sync reinstalls node_modules with the overlay, never under pins it does not hold", async (t) => {
    const { checkout } = scratch(t)
    const pinned = readFileSync(join(checkout, "package.json"), "utf8")
    writeFileSync(join(checkout, "package.json"), pinned.replace("0.52.3", "0.57.1-dev.1"))
    writeInstallRecord(checkout, { schema: "starci/deps-install-local", registry: "http://127.0.0.1:4873/", packages: [{ name: "@starci/grammar", version: "0.57.1-dev.1", pins: [{ file: "package.json", field: "dependencies", spec: "0.52.3" }] }] })
    writeFileSync(gitIn(checkout, "rev-parse", "--path-format=absolute", "--git-path", "starci-dev-sync-unswapped"), "x\n")
    const dry = await devSync(request(checkout, { local: ["@starci/grammar@0.57.1-dev.1"] }))
    assert.doesNotMatch(dry.message, /already installed/u)
    assert.match(dry.message, /would run npm ci/u)
    assert.match(dry.message, /would install from the local registry: @starci\/grammar@0\.57\.1-dev\.1/u)
})

void test("a staged install that does not resolve is refused before anything stops; a miss the lockfile itself makes is said and swapped in", async (t) => {
    const { checkout, pusher, base } = scratch(t)
    const start = gitIn(checkout, "rev-parse", "HEAD")
    lockfileMoved(pusher, checkout)
    const staging = join(base, ".checkout.starci-next")
    const stage: NonNullable<DevSyncDeps["stage"]> = {
        tree: () => {
            mkdirSync(staging, { recursive: true })
            return Promise.resolve(staging)
        },
        outputs: () => Promise.resolve(["node_modules"]),
        tracked: () => Promise.resolve([]),
        swap: () => Promise.resolve({ moved: ["node_modules"], copied: [], relinked: 0, aside: [] }),
    }
    const log: string[] = []
    const miss: NonNullable<DevSyncDeps["smoke"]> = () => [{ from: "node_modules/next/node_modules/postcss", name: "picocolors", reason: "a dependency of postcss that is not found in any node_modules up the chain" }]
    await assert.rejects(devSync(request(checkout, { execute: true, restart: true }), fakeDeps(log, { stage, smoke: miss })), refused("LANE_PULL_SMOKE", "nothing was stopped and nothing moved"))
    assert.equal(log.some((line) => line.startsWith("stop")), false)
    assert.equal(gitIn(checkout, "rev-parse", "HEAD"), start)
    const gap: NonNullable<DevSyncDeps["smoke"]> = () => [{ from: "node_modules/@react-spectrum/color", name: "@adobe/react-spectrum", reason: "a dependency of @react-spectrum/color that is not found in any node_modules up the chain, and package-lock.json installs none there either", gap: true }]
    const said: string[] = []
    const after: string[] = []
    const done = await devSync({ ...request(checkout, { execute: true, restart: true }), say: (line) => said.push(line) }, fakeDeps(after, { stage, smoke: gap }))
    assert.equal(done.data.restart, "done")
    assert.equal(after.filter((line) => line.startsWith("npm ci")).length, 1, `the gap is no reason for a second npm ci: ${after.join(", ")}`)
    assert.ok(said.some((line) => line.startsWith("package-lock.json itself installs no @adobe/react-spectrum from node_modules/@react-spectrum/color")), said.join("\n"))
    assert.equal(said.some((line) => line.includes("does not resolve")), false)
})

void test("a swapped install that does not resolve (picocolors from next/node_modules/postcss) is replaced by a clean npm ci in place, prepared again, and the restart follows", async (t) => {
    const { checkout, pusher, base } = scratch(t)
    lockfileMoved(pusher, checkout)
    const log: string[] = []
    const staging = join(base, ".checkout.starci-next")
    const stage: NonNullable<DevSyncDeps["stage"]> = {
        tree: () => {
            mkdirSync(staging, { recursive: true })
            return Promise.resolve(staging)
        },
        outputs: () => Promise.resolve(["node_modules"]),
        tracked: () => Promise.resolve([]),
        swap: () => {
            log.push("swap")
            return Promise.resolve({ moved: ["node_modules"], copied: [], relinked: 0, aside: [] })
        },
    }
    let swapped = true
    const smoke: NonNullable<DevSyncDeps["smoke"]> = (at) => {
        if (at === staging) {
            log.push("smoke (staged)")
            return []
        }
        log.push(swapped ? "smoke (swapped)" : "smoke (clean)")
        const broken = swapped
        swapped = false
        return broken ? [{ from: "node_modules/next/node_modules/postcss", name: "picocolors", reason: "a dependency of postcss that is not found in any node_modules up the chain" }] : []
    }
    const said: string[] = []
    await devSync({ ...request(checkout, { execute: true, restart: true }), say: (line) => said.push(line) }, fakeDeps(log, { stage, smoke }))
    const from = log.indexOf("swap")
    assert.deepEqual(log.slice(from).filter((line) => !line.startsWith("rename")), ["swap", "smoke (swapped)", "npm ci (node_modules moved aside)", "prepare", "smoke (clean)", "restart api,web"])
    assert.ok(log.indexOf("smoke (staged)") < log.indexOf("stop api,web"), "the staged install is checked before anything stops")
    assert.ok(said.some((line) => line.includes("the swapped install does not resolve (picocolors from node_modules/next/node_modules/postcss) though the staged one did")))
    assert.ok(said.includes("the clean install resolves"))
    assert.equal(existsSync(join(gitIn(checkout, "rev-parse", "--path-format=absolute", "--git-path", "starci-dev-sync-unswapped"))), false, "a clean install clears the mark")
})

void test("a hotfix committed and pushed from the checkout itself is synced from where the checkout was: the side restarts, light skips the prepare, the full steps run it", async (t) => {
    const { checkout } = scratch(t)
    const start = gitIn(checkout, "rev-parse", "HEAD")
    mkdirSync(join(checkout, "be"), { recursive: true })
    writeFileSync(join(checkout, "be", "main.ts"), "export {}\n")
    gitIn(checkout, "add", ".")
    gitIn(checkout, "commit", "-q", "-m", "hotfix in place")
    gitIn(checkout, "push", "-q", "origin", "dev")
    const light: string[] = []
    const done = await devSync(request(checkout, { execute: true, restart: true, since: start, light: true }), fakeDeps(light))
    assert.deepEqual(light, ["restart api"], "the api restarts on its own build; nothing is installed or prepared")
    assert.deepEqual(done.data.sides, ["be"])
    assert.equal(done.data.from, start)
    const full: string[] = []
    await devSync(request(checkout, { execute: true, restart: true, since: start, light: false }), fakeDeps(full))
    assert.deepEqual(full, ["prepare", "restart api"], "without light the prepare scripts run before the restart")
})
