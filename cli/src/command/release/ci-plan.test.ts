// The harness's CI played end to end on a throwaway repository: the real script of ci.yml's plan step (which runs the real `release affected`), and the real gate of publish.yml
// (publish-gate.mts) on the plan it wrote. A wrong plan would let a package out that nothing judged: each case says which packages get a job, and what publishes when a job
// the plan wanted is not there.
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import type { SpawnSyncReturns } from "node:child_process"
import { createHash } from "node:crypto"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"
import { parse } from "yaml"
import { affectedBy } from "../../shared/release/affected.js"
import { fakeBuild, gateOnce, harnessLike, manifest } from "../../shared/release/check-cache-fixture.js"
import type { Repo } from "../../shared/release/check-cache-fixture.js"
import { greenRecord, loadPrimitives, recordFile } from "../../shared/release/check-cache.js"

const harness = fileURLToPath(new URL("../../../../", import.meta.url))

interface Workflow {
    readonly jobs: { readonly plan: { readonly steps: readonly { readonly id?: string; readonly run?: string }[] } }
}
interface CiPlan {
    readonly affected: readonly string[]
    readonly matrix: { readonly include: readonly { readonly package: string; readonly name: string; readonly test: string; readonly steps: string }[] }
    readonly parts: { readonly include: readonly { readonly package: string; readonly name: string; readonly part: string; readonly test: string }[] }
    readonly reused: { readonly packages: readonly string[]; readonly harness: boolean }
    readonly harness: boolean
    readonly every?: boolean
    readonly jobs?: readonly string[]
    readonly sha?: string
    readonly judged?: { readonly run: number; readonly sha: string }
}

const planScript = (id = "plan"): string => {
    const workflow = parse(readFileSync(join(harness, ".github/workflows/ci.yml"), "utf8")) as Workflow
    return workflow.jobs.plan.steps.find((step) => step.id === id)?.run ?? ""
}

void test("a job uses the plan build only when its files are intact and otherwise builds locally", () => {
    const action = parse(readFileSync(join(harness, ".github/actions/cli-install/action.yml"), "utf8")) as { runs: { steps: { id: string; run: string }[] } }
    const install = action.runs.steps.find((step) => step.id === "install")?.run
    assert.ok(install)
    for (const state of ["valid", "missing", "damaged"]) {
        const dir = mkdtempSync(join(tmpdir(), "starci-ci-build-"))
        try {
            const run: SpawnSyncReturns<string> = spawnSync("bash", ["-c", `
                npm() { echo "npm $*"; }
                node() { echo "local build" >&2; }
                mkdir -p cli prepared/dist
                echo built > prepared/dist/main.js
                (cd prepared && sha256sum dist/main.js > manifest)
                if [ "$STATE" = damaged ]; then echo changed > prepared/dist/main.js; fi
                ${install}
            `], {
                cwd: dir, encoding: "utf8",
                env: { ...process.env, RUNNER_TEMP: dir, STATE: state, FETCHED: String(state !== "missing"), BUILD_HERE: "true", GITHUB_OUTPUT: join(dir, "outputs") },
            })
            assert.equal(run.status, 0, run.stderr)
            assert.equal(existsSync(join(dir, "cli/dist/main.js")), state === "valid")
            assert.equal(run.stdout.includes("npm run build"), state !== "valid")
        } finally {
            rmSync(dir, { recursive: true, force: true })
        }
    }
})

void test("CI requires a prior green ancestor, a green verifier and matching runner evidence", () => {
    const repo = harnessLike()
    try {
        const prior = repo.commit()
        const head = repo.commit({ "cli/src/new.ts": "export {}" })
        const script = `gh() {
            printf '%s\\n' "$*" >> "$RUNNER_TEMP/asked"
            case "$*" in
                *cache-verify*) echo "$VERIFY" ;;
                *download*)
                    [ "$MATCH" != missing ] || return 1
                    mkdir -p "$RUNNER_TEMP/prior-plan"
                    node -e 'require("node:fs").writeFileSync(process.argv[1], JSON.stringify({ sha: process.env.PRIOR, environment: process.argv[2] }))' "$RUNNER_TEMP/prior-plan/ci-plan.json" "$environment$MATCH" ;;
                *) printf '5 %s\\n4 %s\\n' "$GITHUB_SHA" "$PRIOR" ;;
            esac
        }
        ${planScript("base")}`
        const asked = join(repo.root, "asked")
        const baseOf = (before: string, verify: string, event = "push", match = "missing", ref = "refs/heads/main", baseRef = ""): string => {
            const output = join(repo.root, "outputs")
            writeFileSync(output, "")
            writeFileSync(asked, "")
            const run = spawnSync("bash", ["-c", script], {
                cwd: repo.root, encoding: "utf8",
                env: { ...process.env, GITHUB_EVENT_NAME: event, GITHUB_REF: ref, GITHUB_SHA: head, GITHUB_BASE_REF: baseRef, PR_BASE: before, GITHUB_REPOSITORY: "demo/repo", GITHUB_OUTPUT: output, PRIOR: before, MATCH: match, VERIFY: verify, RUNNER_TEMP: repo.root },
            })
            assert.equal(run.status, 0, run.stderr)
            return readFileSync(output, "utf8")
        }
        assert.match(baseOf(head, "success"), /^base=$/mu)
        assert.match(baseOf(prior, "failure", "push", ""), /^cache_base=$/mu)
        assert.match(baseOf(prior, "success", "push", "changed"), /^cache_base=$/mu)
        assert.ok(baseOf(prior, "success", "push", "").includes(`cache_base=${prior}`))
        assert.match(baseOf(prior, "success"), /^base=\w{40}$/mu)
        assert.match(baseOf(prior, "success"), /^cache_base=$/mu, "missing evidence")
        assert.match(readFileSync(asked, "utf8"), /ci\.yml\/runs\?branch=main&status=success&per_page=100 .*IN\("push"\)/u, "main is measured from its pushes alone")
        assert.match(baseOf(prior, "success", "workflow_dispatch"), /^base=$/mu)
        assert.equal(readFileSync(asked, "utf8"), "", "a dispatch on a ref that is not dev checks everything")
        assert.match(baseOf(prior, "success", "workflow_dispatch", "", "refs/heads/lane/x"), /^base=$/mu)
        const dispatched = baseOf(prior, "success", "workflow_dispatch", "", "refs/heads/dev")
        assert.ok(dispatched.includes(`base=${prior}\n`) && dispatched.includes(`cache_base=${prior}\n`), dispatched)
        assert.match(dispatched, /^release=true$/mu, "the run that prepares main packs what the release publishes")
        assert.match(dispatched, /^every=true$/mu)
        assert.match(readFileSync(asked, "utf8"), /ci\.yml\/runs\?branch=main&status=success&per_page=100 .*IN\("push"\)/u, "it is measured like main itself")
        const pull = baseOf(prior, "success", "pull_request", "", "refs/pull/1/merge", "dev")
        assert.ok(pull.includes(`base=${prior}\n`))
        assert.match(pull, /^release=false\nevery=false$/mu)
        assert.match(readFileSync(asked, "utf8"), /branch=dev&.*IN\("push","workflow_dispatch"\)/u, "a pull request into dev is measured from dev's own runs")
    } finally {
        repo.done()
    }
})

void test("ci.yml starts on a push of dev only while the repository's switch of unchecked landings is off", () => {
    const workflow = parse(readFileSync(join(harness, ".github/workflows/ci.yml"), "utf8")) as { on: { push: { branches: readonly string[] } } }
    const truth = parse(readFileSync(join(harness, "cli/data/unchecked.yaml"), "utf8")) as { data: { land: { unchecked: boolean } } }
    assert.equal(workflow.on.push.branches.includes("dev"), !truth.data.land.unchecked)
    assert.ok(workflow.on.push.branches.includes("main"))
})

/** What the plan job of ci.yml writes for the head of `repo`, or its exit code when it fails. `built` are the folders the job built before it; `level` is a pull request into dev (`dev`) or main (`full`), the run that prepares main (`every`), or one without records (`cold`). */
const planOf = (repo: Repo, base: string, built: readonly string[], level: string): { readonly exit: number; readonly plan: CiPlan | undefined; readonly output: string } => {
    mkdirSync(join(repo.root, "cli/dist"), { recursive: true })
    writeFileSync(join(repo.root, "cli/dist/main.js"), `await import(${JSON.stringify(new URL("../../main.js", import.meta.url).href)})\n`)
    for (const dir of built) fakeBuild(repo.root, dir)
    const run = spawnSync("bash", ["-c", planScript()], { cwd: repo.root, encoding: "utf8", env: { ...process.env, BASE: base, CACHE_BASE: level === "cold" ? "" : base, RELEASE: String(level === "full" || level === "every"), EVERY: String(level === "every"), GITHUB_EVENT_NAME: "pull_request", GITHUB_SHA: "head", BUILT: built.join(" "), GITHUB_OUTPUT: join(repo.root, "cli/dist/output") } })
    const file = join(repo.root, "ci-plan.json")
    const plan = existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as CiPlan) : undefined
    rmSync(file, { force: true })
    rmSync(join(repo.root, "affected.json"), { force: true })
    return { exit: run.status ?? 1, plan, output: `${run.stdout}${run.stderr}` }
}

/** What publish.yml publishes and holds of the packages `due`, when the jobs of the plan ran green but for those `without` names. */
const publishOf = (plan: CiPlan, due: readonly string[], without: readonly string[] = [], planned = "success"): { readonly publish: string; readonly held: string } => {
    const dir = mkdtempSync(join(tmpdir(), "starci-ci-plan-"))
    try {
        const jobs = [{ name: "plan", conclusion: planned }, { name: "gate (repo) shape", conclusion: "success" }, { name: "harness", conclusion: plan.harness ? "success" : "skipped" }, ...plan.matrix.include.filter((entry) => !without.includes(entry.package)).map((entry) => ({ name: `package (${entry.name})`, conclusion: "success" })), ...plan.parts.include.filter((entry) => !without.includes(`${entry.package} ${entry.part}`)).map((entry) => ({ name: `package (${entry.name}, ${entry.part})`, conclusion: "success" }))]
        const nameIn = (folder: string): string => `@starci/${folder.slice("packages/".length)}`
        writeFileSync(join(dir, "plan.json"), JSON.stringify({ data: { rows: due.map((folder) => ({ action: "publish", dir: folder, package: nameIn(folder), version: "9.9.9" })) } }))
        writeFileSync(join(dir, "every.json"), JSON.stringify({ data: { packages: due.map((folder) => ({ dir: folder, name: nameIn(folder), build: [folder] })) } }))
        writeFileSync(join(dir, "jobs.jsonl"), jobs.map((job) => JSON.stringify(job)).join("\n"))
        writeFileSync(join(dir, "out"), "")
        const run = spawnSync(process.execPath, [join(harness, ".github/scripts/publish-gate.mts")], { encoding: "utf8", env: { ...process.env, PLAN: join(dir, "plan.json"), EVERY: join(dir, "every.json"), JOBS: join(dir, "jobs.jsonl"), TESTED: JSON.stringify(plan), GITHUB_OUTPUT: join(dir, "out") } })
        assert.equal(run.status, 0, run.stderr)
        const out = readFileSync(join(dir, "out"), "utf8")
        return { publish: /^publish=(.*)$/mu.exec(out)?.[1] ?? "?", held: /^held=(.*)$/mu.exec(out)?.[1] ?? "?" }
    } finally {
        rmSync(dir, { recursive: true, force: true })
    }
}

const GALLERY = "packages/gallery"
const GRAMMAR = "packages/grammar"
const ICONS = "packages/heroicons"

/** The plan of a commit of `files` over a base that holds a green record of every step; `spoil` changes the base before it is committed. */
const played = async (files: Readonly<Record<string, string>>, built: readonly string[], check: (seen: ReturnType<typeof planOf>, jobs: readonly string[]) => void, spoil: (repo: Repo) => void = () => undefined, extra: (repo: Repo) => Promise<void> | void = () => undefined, level = "dev"): Promise<void> => {
    const repo = harnessLike()
    try {
        await gateOnce(repo)
        spoil(repo)
        const base = repo.commit()
        repo.write(files)
        await extra(repo)
        repo.commit()
        const seen = planOf(repo, base, built, level)
        check(seen, (seen.plan?.matrix.include ?? []).map((entry) => entry.package))
    } finally {
        repo.done()
    }
}

void test("a changed package gets a job, and nothing else does", async () => {
    await played({ "packages/heroicons/src/index.ts": "export const icon = 2\n" }, [], ({ plan, output }, jobs) => {
        assert.ok(plan !== undefined, output)
        assert.deepEqual(jobs, [ICONS])
        assert.equal(publishOf(plan, [ICONS]).publish, ICONS)
    })
})

void test("a sibling whose output moved starts its dependants too", async () => {
    await played({ "packages/grammar/src/tabs.ts": "export const tabs = 2\n" }, [GRAMMAR], ({ plan, output }, jobs) => {
        assert.ok(plan !== undefined, output)
        assert.deepEqual(jobs, [GALLERY, GRAMMAR])
        assert.deepEqual(publishOf(plan, [GALLERY], [GALLERY]), { publish: "", held: GALLERY }, "its job is not there")
    })
})

void test("a sibling whose output stayed the same starts itself alone, and the plan names its dependants as proven", async () => {
    await played({ "packages/grammar/src/tabs.ts": "// a word\nexport const tabs = 1\n" }, [GRAMMAR], ({ plan, output }, jobs) => {
        assert.ok(plan !== undefined, output)
        assert.deepEqual(jobs, [GRAMMAR])
        assert.deepEqual(plan.reused.packages, [GALLERY])
        assert.equal(publishOf(plan, [GALLERY]).publish, GALLERY, "proven at the trusted base")
        assert.deepEqual(publishOf(plan, [GRAMMAR], [GRAMMAR]), { publish: "", held: GRAMMAR })
    })
})

void test("a record with a different shape at the trusted base leaves the job to CI", async () => {
    await played({ "packages/heroicons/CHANGELOG.md": "# 1.0.1\n" }, [], ({ plan, output }, jobs) => {
        assert.ok(plan !== undefined, output)
        assert.deepEqual(jobs, [ICONS])
        assert.deepEqual(plan.reused.packages, [])
        assert.equal(publishOf(plan, [ICONS], [ICONS]).held, ICONS)
    }, (repo) => {
        const file = join(repo.root, recordFile("test", ICONS))
        const line = readFileSync(file, "utf8")
        writeFileSync(file, line.replace('"parts":{', '"parts":{"other":"shape",'))
    })
})

void test("a missing record gives the package its job, and without that job nothing of it publishes", async () => {
    const spoil = (repo: Repo): void => { rmSync(join(repo.root, recordFile("test", ICONS))) }
    await played({ "packages/heroicons/CHANGELOG.md": "# 1.0.1\n" }, [], ({ plan, output }, jobs) => {
        assert.ok(plan !== undefined, output)
        assert.deepEqual(jobs, [ICONS])
        assert.deepEqual(plan.reused.packages, [])
        assert.deepEqual(publishOf(plan, [ICONS], [ICONS]), { publish: "", held: ICONS })
        assert.deepEqual(publishOf({ ...plan, matrix: { include: [] } }, [ICONS]), { publish: "", held: ICONS }, "a plan that forgot the package holds it as well")
    }, spoil)
})

void test("a hand-made record stops the plan, or, made without a fault, is no proof: the package gets its job, and without it nothing of it publishes", async () => {
    const source = { "packages/heroicons/src/index.ts": "export const icon = broken\n" }
    await played(source, [], ({ exit, plan, output }) => {
        assert.notEqual(exit, 0, output)
        assert.match(output, /HARNESS_CHECK_CACHE_FORGED/u)
        assert.equal(plan, undefined, "no plan, so publish.yml has nothing to go by")
        const proven = { affected: [ICONS], matrix: { include: [] }, parts: { include: [] }, reused: { packages: [ICONS], harness: false }, harness: false }
        assert.deepEqual(publishOf(proven, [ICONS], [], "failure"), { publish: "", held: ICONS }, "and a run whose plan is red publishes nothing, whatever a plan would say")
    }, undefined, (repo) => {
        const file = join(repo.root, recordFile("test", ICONS))
        writeFileSync(file, readFileSync(file, "utf8").replace(/"own":"[0-9a-f]{8}/u, '"own":"00000000'))
    })
    await played(source, [], ({ plan, output }, jobs) => {
        assert.ok(plan !== undefined, output)
        assert.deepEqual(jobs, [ICONS], "a record counts at the trusted base alone")
        assert.deepEqual(publishOf(plan, [ICONS], [ICONS]), { publish: "", held: ICONS })
    }, undefined, async (repo) => {
        // Made with the CLI's own code: its hash is right, and it says that each spec file ran green and read nothing, so nothing could ever move it.
        const p = await loadPrimitives()
        await gateOnce(repo)
        const file = join(repo.root, recordFile("test", ICONS))
        const { parts } = p.parseRecords(readFileSync(file, "utf8")).records[0]?.data as { readonly parts: { readonly judge: string; readonly tool: string } }
        const unit = { read: "", own: createHash("sha256").update("").digest("hex"), built: {} }
        const units = Object.fromEntries(["index", "names"].map((name) => [`${ICONS}/src/${name}.spec.ts`, unit]))
        writeFileSync(file, p.serializeRecords([greenRecord(ICONS, "test", { judge: parts.judge, tool: parts.tool }, { reads: [], units, builds: {} }, p.combineHashes)]))
        repo.write({ "packages/heroicons/src/index.ts": "export const icon = worse\n" })
        assert.ok(!(await gateOnce(repo)).ran.includes("test packages/heroicons"), "it convinces a gate that believes the tree it lies in")
    })
})

void test("main still builds every tarball but reuses a proven test", async () => {
    await played({ "packages/grammar/src/tabs.ts": "// a word\nexport const tabs = 1\n" }, [GRAMMAR], ({ plan, output }, jobs) => {
        assert.ok(plan !== undefined, output)
        assert.deepEqual(jobs, [GALLERY, GRAMMAR])
        assert.deepEqual(plan.reused, { packages: [], harness: false })
        assert.equal(plan.matrix.include[0]?.test, "")
        assert.equal(publishOf(plan, [GALLERY], [GALLERY]).held, GALLERY)
    }, undefined, undefined, "full")
})

void test("the run that prepares main gives a package the change leaves alone its job when a record of it is missing, packs those the change touches, and names every job that must end green", async () => {
    await played({ "packages/grammar/src/tabs.ts": "// a word\nexport const tabs = 1\n" }, [GRAMMAR], ({ plan, output }, jobs) => {
        assert.ok(plan !== undefined, output)
        assert.deepEqual(jobs, [GALLERY, GRAMMAR, ICONS])
        assert.deepEqual(plan.affected, [GALLERY, GRAMMAR])
        assert.equal(plan.matrix.include[0]?.test, "", "proven: its job is there for the tarball")
        assert.equal(plan.matrix.include[2]?.test, "npm test")
        assert.equal(plan.every, true)
        assert.deepEqual(plan.jobs, ["plan", "package (@starci/gallery)", "package (@starci/grammar)", "package (@starci/heroicons)", "harness", "esm-dist", "ci"], "the CLI has no record here, so it is judged too")
    }, (repo) => { rmSync(join(repo.root, recordFile("test", ICONS))) }, undefined, "every")
    await played({ "packages/heroicons/src/index.ts": "export const icon = 2\n" }, [], ({ plan }) => {
        assert.equal(plan?.every, false)
        assert.ok(!plan.jobs?.includes("esm-dist"))
    })
})

void test("a tree a run of dev judged plans no job, and its plan is that run's with the run's name; the plan's own answer is taken as it is", () => {
    const repo = harnessLike()
    try {
        const of = { sha: "dev", environment: "linux", base: "b", affected: [ICONS], matrix: { include: [{ package: ICONS, name: "@starci/heroicons" }] }, parts: { include: [] }, reused: { packages: [], harness: false }, harness: true, every: true, jobs: ["plan"] }
        const answer = { data: { judged: { run: 7, sha: "dev", plan: of }, summary: ["judged"], packages: [], matrix: { include: [] }, parts: { include: [] }, harness: false } }
        repo.write({ "cli/dist/main.js": `require("node:fs").writeFileSync("asked", process.argv.slice(2).join(" ")); console.log(${JSON.stringify(JSON.stringify(answer))})\n`, "cli/dist/package.json": '{ "type": "commonjs" }' })
        const output = join(repo.root, "outputs")
        writeFileSync(output, "")
        const run = spawnSync("bash", ["-c", planScript()], { cwd: repo.root, encoding: "utf8", env: { ...process.env, BASE: "b", CACHE_BASE: "", TOOLCHAIN: "other", RELEASE: "true", EVERY: "false", GITHUB_EVENT_NAME: "push", GITHUB_SHA: "main", BUILT: "", GITHUB_OUTPUT: output } })
        assert.equal(run.status, 0, run.stderr)
        assert.match(readFileSync(join(repo.root, "asked"), "utf8"), /--judged/u)
        const lines = readFileSync(output, "utf8").split("\n")
        for (const line of ["judged=7", "packages=false", "has_parts=false", "harness=false"]) assert.ok(lines.includes(line), line)
        const plan = JSON.parse(readFileSync(join(repo.root, "ci-plan.json"), "utf8")) as CiPlan
        assert.deepEqual(plan, { ...of, sha: "main", judged: { run: 7, sha: "dev" } })
        assert.equal(publishOf(plan, [ICONS]).publish, ICONS)
        assert.equal(publishOf(plan, [ICONS], [ICONS]).held, ICONS, "a job that run lacks holds the package still")
    } finally {
        repo.done()
    }
})

void test("a missing lint record runs lint without losing the test proof, and a cold run skips neither", async () => {
    const repo = harnessLike()
    try {
        repo.commit({ [`${ICONS}/package.json`]: manifest("@starci/heroicons", { build: "tsc", lint: "eslint .", test: "node --test" }) })
        await gateOnce(repo)
        rmSync(join(repo.root, recordFile("lint", ICONS)), { force: true })
        const base = repo.commit()
        repo.commit({ [`${ICONS}/CHANGELOG.md`]: "# release\n" })
        const warm = planOf(repo, base, [], "dev").plan?.matrix.include[0]
        assert.equal(warm?.package, ICONS)
        assert.equal(warm.steps, "declarations lint")
        assert.equal(warm.test, "")
        const cold = planOf(repo, base, [], "cold").plan?.matrix.include[0]
        assert.equal(cold?.package, ICONS)
        assert.equal(cold.steps, "declarations lint")
        assert.equal(cold.test, "npm test")
    } finally {
        repo.done()
    }
})

const HFS = "packages/hfs"

void test("a job runs the spec files the change reaches and no other", async () => {
    const one = 'node --test "src/index.spec.ts"'
    for (const level of ["dev", "full"]) {
        await played({ "packages/heroicons/src/index.ts": "export const icon = 2\n" }, [], ({ plan, output }) => {
            assert.ok(plan !== undefined, output)
            assert.deepEqual(plan.matrix.include.filter((entry) => entry.package === ICONS).map((entry) => entry.test), [one], "names.spec.ts never read index.ts")
            assert.match(output, /packages\/heroicons: 1 of 2 spec file\(s\) run/u)
        }, undefined, undefined, level)
    }
    await played({ "packages/heroicons/src/more.spec.ts": "export {}\n" }, [], ({ plan, output }) => {
        assert.deepEqual(plan?.matrix.include.map((entry) => entry.test), ['node --test "src/more.spec.ts"'], output)
    })
})

void test("the heavy spec files of a package run in jobs of their own, and each of them holds the package", () => {
    const repo = harnessLike()
    try {
        const base = repo.commit({ "packages/hfs/package.json": manifest("@starci/hfs", { typecheck: "tsc", test: 'npm run typecheck && node scripts/node-test.mjs "**/*.spec.mts"' }), "packages/hfs/src/app.heavy.spec.mts": "export {}\n", "packages/hfs/src/build.heavy.spec.mts": "export {}\n" })
        repo.commit({ "packages/hfs/src/recipients.spec.mts": "export {}\n" })
        const { plan, output } = planOf(repo, base, [], "cold")
        assert.ok(plan !== undefined, output)
        assert.equal(plan.matrix.include.find((entry) => entry.package === HFS)?.test, 'node scripts/node-test.mjs "**/*.spec.mts" --group light')
        assert.deepEqual(plan.parts.include.map((entry) => [entry.package, entry.part, entry.test]), ["1/2", "2/2"].map((shard) => [HFS, `heavy ${shard}`, `node scripts/node-test.mjs "**/*.spec.mts" --group heavy --shard ${shard}`]))
        assert.deepEqual(publishOf(plan, [HFS]), { publish: HFS, held: "" })
        for (const part of ["heavy 1/2", "heavy 2/2"]) assert.ok(plan.jobs?.includes(`package (@starci/hfs, ${part})`), "a release needs each of them green")
        assert.deepEqual(publishOf(plan, [HFS], [`${HFS} heavy 2/2`]), { publish: "", held: HFS }, "one of them is not there")
    } finally {
        repo.done()
    }
})

void test("many light spec files are dealt out over jobs of their own, and a red one stops the package", () => {
    const repo = harnessLike()
    try {
        const specs = Object.fromEntries(Array.from({ length: 300 }, (_, at) => [`packages/hfs/src/s${String(at)}.spec.mts`, "export {}\n"]))
        const base = repo.commit({ "packages/hfs/package.json": manifest("@starci/hfs", { typecheck: "tsc", test: 'npm run typecheck && node scripts/node-test.mjs "**/*.spec.mts"' }), ...specs })
        repo.commit({ "packages/hfs/src/recipients.ts": "export {}\n", "packages/grammar/src/tabs.ts": "export const tabs = 2\n" })
        const { plan, output } = planOf(repo, base, [], "cold")
        assert.ok(plan !== undefined, output)
        assert.equal(plan.matrix.include.find((entry) => entry.package === HFS)?.test, "")
        assert.deepEqual(plan.parts.include.map((entry) => entry.part), ["light 1/3", "light 2/3", "light 3/3"])
        // The job that builds most folders is asked for first: gallery builds grammar before itself.
        assert.deepEqual(plan.matrix.include.map((entry) => entry.package), ["packages/gallery", "packages/grammar", "packages/hfs"])
        assert.deepEqual(publishOf(plan, [HFS]), { publish: HFS, held: "" })
        for (const part of ["light 1/3", "light 2/3", "light 3/3"]) assert.ok(plan.jobs?.includes(`package (@starci/hfs, ${part})`), "a release needs each of them green")
        assert.deepEqual(publishOf(plan, [HFS], [`${HFS} light 3/3`]), { publish: "", held: HFS })
    } finally {
        repo.done()
    }
})

/** The workflow of the fixture: a plan job and the job each package runs. */
const workflow = (test: string, plan = "echo plan"): string => `jobs:\n  plan:\n    steps:\n      - run: ${plan}\n  package:\n    name: package\n    steps:\n      - run: ${test}\n`

void test("a change under .github is every package's only when it moves what a package job runs; a script is that of the packages that name it, and all of it the CLI's", async () => {
    const repo = harnessLike()
    try {
        const base = repo.commit({
            ".github/workflows/ci.yml": workflow("npm test"),
            ".github/scripts/spec-temp.mts": 'import "./spec-end.mts"\n',
            ".github/scripts/spec-end.mts": "export {}\n",
            "packages/heroicons/package.json": manifest("@starci/heroicons", { test: 'node --import ../../.github/scripts/spec-temp.mts --test "src/**/*.spec.ts"' }),
        })
        const planOf = async (files: Readonly<Record<string, string>>): Promise<{ readonly full: boolean; readonly dirs: readonly string[]; readonly harness: boolean }> => {
            const plan = await affectedBy(repo.root, base, repo.commit(files))
            return { full: plan.full, dirs: plan.packages.map((pkg) => pkg.dir), harness: plan.harness }
        }
        assert.deepEqual(await planOf({ ".github/workflows/publish.yml": "jobs: {}\n" }), { full: false, dirs: [], harness: true }, "another workflow")
        assert.deepEqual(await planOf({ ".github/workflows/ci.yml": workflow("npm test", "echo more") }), { full: false, dirs: [], harness: true }, "another job of the same one")
        assert.deepEqual(await planOf({ ".github/scripts/spec-end.mts": "export const end = 1\n" }), { full: false, dirs: ["packages/heroicons"], harness: true }, "a script another one imports")
        const all = await planOf({ ".github/workflows/ci.yml": workflow("npm test -- --more", "echo more") })
        assert.equal(all.full, true, "the job of the packages")
        assert.equal(all.dirs.length, 4)
        assert.equal((await planOf({ ".github/workflows/ci.yml": `${workflow("npm test")}  part:\n    steps:\n      - run: npm test\n` })).full, true, "the job of the further spec parts")
        assert.equal((await planOf({ ".github/workflows/ci.yml": "jobs: [\n" })).full, true, "a workflow nobody can read")
    } finally {
        repo.done()
    }
})
