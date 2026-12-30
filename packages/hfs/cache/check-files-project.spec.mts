import assert from "node:assert/strict"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import test, { type TestContext } from "node:test"
import { checkProjectFiles, selectedCoverage, type ProjectFiles } from "../test/helpers/check-files-project.mts"

function setup(t: TestContext, gate: string, files: string[]): ProjectFiles {
    const repoRoot = fs.mkdtempSync(path.join(os.tmpdir(), "project-files-"))
    t.after(() => fs.rmSync(repoRoot, { recursive: true, force: true }))
    return { repoRoot, gate, env: {}, tracked: files, files, explain: () => {},
        run: async () => assert.fail("unexpected command"), execute: async () => assert.fail("unexpected child") }
}

test("a local UI selection without a linked screen cannot certify the gallery", async t => {
    const result = await checkProjectFiles(setup(t, "uiaudit", ["be/test.ts"]))
    assert.equal(result.checked, 0)
    assert.ok(result.lines?.length)
})

test("production audit expands to the lock, executes once and preserves failure", async t => {
    const input = setup(t, "audit", ["be/code.ts"])
    fs.mkdirSync(path.join(input.repoRoot, ".github", "workflows"), { recursive: true })
    fs.writeFileSync(path.join(input.repoRoot, ".github/workflows/ci.yml"), "jobs:\n  fast:\n    steps:\n      - name: production dependency audit\n        run: npx --no-install starci app audit --omit-dev --level=high\n")
    const events: string[] = []
    const tracked = [...input.files, "package-lock.json", "package.json"]
    const skipped = await checkProjectFiles({ ...input, tracked })
    assert.equal(skipped.checked, 0)
    const result = await checkProjectFiles({ ...input, files: ["package.json"], tracked,
        explain: () => events.push("scope"),
        run: async request => {
            events.push("run")
            assert.ok(request.argv.join(" ").includes("--omit-dev"))
            return { status: 1, stdout: "", stderr: "failure" }
        } })
    assert.deepEqual(events, ["scope", "run"])
    assert.ok(result.expanded.includes("package-lock.json"))
    assert.equal(result.findings[0]?.code, "CI_PARITY_STEP_FAILED")
})

test("a combined test, Sonar and Codecov selection collects just once in either order", async t => {
    const input = setup(t, "test", ["be/src/modules/domain/items/items.service.ts"])
    fs.writeFileSync(path.join(input.repoRoot, "sonar-project.properties"), "sonar.sources=be/src\n")
    fs.writeFileSync(path.join(input.repoRoot, "codecov.yml"), "coverage:\n  status:\n    project:\n      default:\n        target: auto\n    patch:\n      default:\n        target: 80\n")
    for (const gates of [["test", "sonar", "codecov"], ["codecov", "test", "sonar"]]) {
        let calls = 0
        const run = selectedCoverage(async request => {
            calls++
            fs.writeFileSync(path.join(request.coverageDirectory, "lcov.info"), "SF:src/modules/domain/items/items.service.ts\nDA:1,1\nend_of_record\n")
            return { checked: 2, expanded: [], findings: [] }
        })
        for (const gate of gates) {
            const report = await run({ ...input, gate })
            assert.equal(report.checked, gate === "test" ? 2 : 1)
            if (gate !== "test") assert.ok(report.lines?.some(line => line.includes(gate)))
        }
        assert.equal(calls, 1)
    }
})

for (const gate of ["sonar", "codecov"]) test(gate + " uses isolated coverage of selected lines only", async t => {
    const input = setup(t, gate, ["be/src/modules/domain/items/items.service.ts"])
    fs.writeFileSync(path.join(input.repoRoot, "sonar-project.properties"), "sonar.sources=be/src\n")
    fs.writeFileSync(path.join(input.repoRoot, "codecov.yml"), "coverage:\n  status:\n    project:\n      default:\n        target: auto\n    patch:\n      default:\n        target: 80\n")
    let temp = ""
    const result = await checkProjectFiles(input, async request => {
        temp = request.coverageDirectory
        fs.writeFileSync(path.join(temp, "lcov.info"), "SF:src/modules/domain/items/items.service.ts\nDA:1,1\nDA:2,0\nend_of_record\nSF:src/other.ts\nDA:1,1\nend_of_record\n")
        return { checked: 1, expanded: ["be/items.spec.ts"], findings: [] }
    })
    assert.equal(fs.existsSync(temp), false)
    assert.ok(result.lines?.some(line => line.includes("50%") && line.includes(gate)))
    assert.equal(result.checked, 1)
})
