/** The project-graph export the result cache reads: the findings of the very graph the rules read, per file, in the shape the rules report them. */
import assert from "node:assert/strict"
import { createRequire } from "node:module"
import { writeFileSync } from "node:fs"
import path from "node:path"
import test from "node:test"
import { projectFixture } from "../../../fixtures/project/tester.ts"
import { projectGraph, projectGraphSnapshot, rules } from "./project-graph.ts"
import * as canon from "../../index.ts"

const ts: object = createRequire(import.meta.url)("typescript")

test("projectGraph answers the findings a project-graph rule reports, by side-relative path, and nothing of that rule for a file without the defect", (t) => {
    const files = {
        "src/modules/domain/purchase/index.ts": "export const purchase = 1;\n",
        "src/modules/domain/purchase/errors/purchase.error.ts": 'export enum PurchaseErrorCode { Missing = "PURCHASE_MISSING" }\n',
        "src/modules/domain/plan/index.ts": "export const plan = 1;\n",
        "src/modules/domain/plan/errors/plan.error.ts": 'export enum PlanErrorCode { Missing = "PLAN_MISSING", Again = "PLAN_MISSING" }\n',
    }
    const fixture = projectFixture({ files })
    t.after(fixture.cleanup)
    const graph = projectGraph({ repoRoot: fixture.root, injectedTypeScript: ts })
    assert.ok(graph.files > 0)
    const duplicate = graph.byFile["src/modules/domain/plan/errors/plan.error.ts"] ?? []
    const unique = duplicate.filter((finding) => finding.rule === "starci-be/error-code-unique")
    assert.equal(unique.length, 1, "the duplicated error code is a finding of the file")
    assert.ok(unique.every((finding) => finding.code === "BE_ERROR_HOME" && finding.line >= 1 && finding.column >= 1))
    assert.ok(duplicate.every((finding, at) => at === 0 || (duplicate[at - 1] as typeof finding).line <= finding.line), "sorted by line")
    assert.equal((graph.byFile["src/modules/domain/purchase/errors/purchase.error.ts"] ?? []).some((finding) => finding.rule === "starci-be/error-code-unique"), false)
    // sorted, and the same answer twice
    assert.deepEqual(projectGraph({ repoRoot: fixture.root, injectedTypeScript: ts }), graph)
})

test("projectGraphSnapshot hands out the graph a lint run built, equal to a fresh projectGraph, and builds nothing again within the run", (t) => {
    // what lint/eslint-list.cts marks its process with: nothing is edited under a run
    const run = Symbol.for("starci.lint-run")
    const marks = globalThis as unknown as Record<symbol, unknown>
    marks[run] = "run"
    t.after(() => { delete marks[run] })
    const fixture = projectFixture({
        files: {
            "src/modules/domain/plan/index.ts": "export const plan = 1;\n",
            "src/modules/domain/plan/errors/plan.error.ts": 'export enum PlanErrorCode { Missing = "PLAN_MISSING", Again = "PLAN_MISSING" }\n',
        },
    })
    t.after(fixture.cleanup)
    const built = projectGraph({ repoRoot: fixture.root, injectedTypeScript: ts })
    assert.deepEqual(projectGraphSnapshot({ repoRoot: fixture.root }), built)
    // the tree grows: a fresh build sees it, the snapshot is the graph the run already holds
    writeFileSync(path.join(fixture.root, "src/modules/domain/plan/errors/plan2.error.ts"), 'export enum Plan2ErrorCode { Missing = "PLAN_MISSING", Again = "PLAN_MISSING" }\n')
    assert.deepEqual(projectGraphSnapshot({ repoRoot: fixture.root }), built)
    assert.notDeepEqual(projectGraph({ repoRoot: fixture.root, injectedTypeScript: ts }), built)
})

test("the canon publishes crossFileInputs, projectGraph and projectGraphSnapshot from its entry", () => {
    assert.equal(canon.projectGraph, projectGraph)
    assert.equal(canon.projectGraphSnapshot, projectGraphSnapshot)
    assert.ok(Array.isArray(canon.crossFileInputs) && canon.crossFileInputs.length > 0)
    for (const rule of Object.keys(rules)) assert.ok(rule in canon.rules)
})

test("a process that stays builds the graph again when a file of the tree moves, in both directions", (t) => {
    const fixture = projectFixture({
        files: {
            "src/modules/domain/plan/index.ts": "export const plan = 1;\n",
            "src/modules/domain/plan/errors/plan.error.ts": 'export enum PlanErrorCode { Missing = "PLAN_MISSING" }\n',
        },
    })
    t.after(fixture.cleanup)
    const file = "src/modules/domain/plan/errors/plan.error.ts"
    const duplicates = (): number => (projectGraphSnapshot({ repoRoot: fixture.root }).byFile[file] ?? []).filter((finding) => finding.rule === "starci-be/error-code-unique").length
    projectGraph({ repoRoot: fixture.root, injectedTypeScript: ts })
    assert.equal(duplicates(), 0)
    writeFileSync(fixture.at(file), 'export enum PlanErrorCode { Missing = "PLAN_MISSING", Again = "PLAN_MISSING" }\n')
    assert.equal(duplicates(), 1)
    writeFileSync(fixture.at(file), 'export enum PlanErrorCode { Missing = "PLAN_MISSING" }\n')
    assert.equal(duplicates(), 0)
})
