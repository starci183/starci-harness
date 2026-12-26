/**
 * R404 across two files (`job-progress-shape`): a job declares `progress` in a queue file, the app's one door follows it. Each case is an
 * app on disk, and ONE file of it is linted, as a lint of changed files does.
 *
 *   node --test src/jobs-progress-door.spec.ts
 */
import assert from "node:assert/strict"
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import test from "node:test"
import tsParser from "@typescript-eslint/parser"
import { Linter } from "eslint"
import { TYPED_ROOT, BE_DECLARATION } from "../fixtures/typed/tester.ts"
import { appDeclaration } from "../fixtures/app.ts"
import { hfsFromDeclaration } from "./lib/hfs.ts"
import { jobProgressShape } from "./jobs.ts"

const JOBS = "src/modules/queues/search/search.contracts.ts"
const DOOR = "src/features/realtime/job-progress/transport/sse/job-progress.controller.ts"

const job = (progress: string): string => `import { defineJob, type JobProgressTopic } from "@starci/jobs"
const guard = (value: unknown): value is { id: string } => typeof value === "object"
const topic = (payload: { id: string }): JobProgressTopic => ({ principalId: payload.id, root: payload.id })
export const JOB = defineJob<{ id: string }>({ name: "search.view", queue: "search", ladder: "background", guard, onceKey: (payload) => payload.id, next: [], effects: []${progress} })
export const KEPT = topic
`

/** Lints `file` of an app that holds `files`, and answers the message ids. */
const lint = (files: Readonly<Record<string, string>>, file: string): string[] => {
    const root = mkdtempSync(join(tmpdir(), "job-progress-"))
    try {
        cpSync(join(TYPED_ROOT, "node_modules/@starci/jobs"), join(root, "node_modules/@starci/jobs"), { recursive: true })
        const all = { "tsconfig.json": JSON.stringify({ compilerOptions: { strict: true, module: "preserve", noEmit: true }, include: ["src/**/*.ts"] }), ...files }
        for (const [path, text] of Object.entries(all)) {
            mkdirSync(dirname(join(root, path)), { recursive: true })
            writeFileSync(join(root, path), text)
        }
        const messages = new Linter({ cwd: root }).verify(
            files[file] ?? "",
            [{
                files: ["**/*.ts"],
                languageOptions: { parser: tsParser, parserOptions: { projectService: true, tsconfigRootDir: root } },
                plugins: { starci: { rules: { "job-progress-shape": jobProgressShape as never } } },
                rules: { "starci/job-progress-shape": "error" },
                settings: { starci: { hfs: hfsFromDeclaration(appDeclaration("be", BE_DECLARATION), root) } },
            }],
            { filename: join(root, file) },
        )
        assert.deepEqual(messages.filter((message) => message.fatal), [])
        return messages.map((message) => message.messageId ?? message.message)
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
}

const PROGRESS = ", progress: { topic }"
const GUARD = "src/modules/domain/job-follow/job-follow.guard.ts"
const MARK = "src/modules/domain/job-follow/job-follow.decorators.ts"
const APP = "src/apps.ts"
const PACKAGES = {
    "node_modules/@nestjs/core/package.json": JSON.stringify({ name: "@nestjs/core", types: "index.d.ts" }),
    "node_modules/@nestjs/core/index.d.ts": "export declare const APP_GUARD: string\n",
}

const plain = "export class JobProgressController {}\n"
const door = `import { FollowsJobs } from "../../../../../modules/domain/job-follow/job-follow.decorators"
@FollowsJobs
export class JobProgressController {}
`
const guarded = {
    ...PACKAGES,
    [MARK]: "export const FollowsJobs = (target: object): void => void target\n",
    [GUARD]: `import type { JobFollow } from "@starci/jobs"
export class JobFollowGuard {
    constructor(private readonly jobs: JobFollow) {}
    canActivate(): Promise<void> { return this.jobs.assertMayFollow({ caller: {}, principalId: "p", roots: [] }) }
}
`,
    [APP]: `import { APP_GUARD } from "@nestjs/core"
import { JobFollowGuard } from "./modules/domain/job-follow/job-follow.guard"
export const providers = [{ provide: APP_GUARD, useClass: JobFollowGuard }]
`,
}

test("a job with progress needs the job-progress door", () => {
    assert.deepEqual(lint({ [JOBS]: job(PROGRESS) }, JOBS), ["noDoor"])
    assert.deepEqual(lint({ [JOBS]: job(PROGRESS), [DOOR]: plain }, JOBS), [])
    assert.deepEqual(lint({ [JOBS]: job("") }, JOBS), [])
})

test("the job-progress door needs a job with progress", () => {
    assert.deepEqual(lint({ ...guarded, [JOBS]: job(""), [DOOR]: door }, DOOR), ["noProgress"])
    assert.deepEqual(lint({ ...guarded, [JOBS]: job(PROGRESS), [DOOR]: door }, DOOR), [])
})

test("the job-progress door needs a registered guard that asks for access, and its mark", () => {
    const app = { ...guarded, [JOBS]: job(PROGRESS), [DOOR]: door }
    assert.deepEqual(lint({ ...app, [APP]: "export const providers = []\n" }, DOOR), ["noGuard"])
    assert.deepEqual(lint({ ...app, [GUARD]: "export class JobFollowGuard {}\n" }, DOOR), ["noGuard"])
    assert.deepEqual(lint({ ...app, [DOOR]: plain }, DOOR), ["noGuard"])
})

test("a guard its own module provides under APP_GUARD by useExisting is registered too", () => {
    const app = { ...guarded, [JOBS]: job(PROGRESS), [DOOR]: door }
    assert.deepEqual(lint({ ...app, [APP]: app[APP].replace("useClass", "useExisting") }, DOOR), [])
})

test("the registered guard asks for access outside the door; an unregistered one, and a follow, stay refused", () => {
    const app = { ...guarded, [JOBS]: job(PROGRESS), [DOOR]: door }
    assert.deepEqual(lint(app, GUARD), [])
    assert.deepEqual(lint({ ...app, [APP]: "export const providers = []\n" }, GUARD), ["followElsewhere"])
    assert.deepEqual(lint({ ...app, [GUARD]: app[GUARD].replace("canActivate(): Promise<void> { return this.jobs.assertMayFollow(", "canActivate(): Promise<void> { void this.jobs.assertMayFollow({ caller: {}, principalId: \"p\", roots: [] }); return this.jobs.follow(") }, GUARD), ["followElsewhere"])
})
