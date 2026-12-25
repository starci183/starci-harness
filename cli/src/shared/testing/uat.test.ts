import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { parse } from "yaml"
import { Refusal } from "../errors.js"
import { commitOfRun, loadUat, makeRunFolder, readJourney, runsToDrop, walkResult, writeResult } from "./uat.js"
import type { WalkFacts } from "./uat.js"

const COMMIT = "a".repeat(40)

const FACTS: WalkFacts = {
    project: "shop",
    journey: "sign-in",
    version: "1.2.0",
    commit: COMMIT,
    env: null,
    forwarded: true,
    started: "2026-12-25T01:02:03.000Z",
    ended: "2026-12-25T01:02:33.000Z",
    receipt: { script: "C:/scratch/sign-in.mjs", container: "starci-uat-1", exitCode: 0, timedOut: false, pages: { opened: 2, serverErrors: 0 } },
}

const JOURNEY = `name: Sign in
who: a buyer with one order
account: [SHOP_UAT_EMAIL, SHOP_UAT_PASSWORD]
steps:
  - do: Open the front page.
  - do: Sign in.
    see: The name of the buyer stands in the bar.
`

const appWith = (journey: string): string => {
    const root = mkdtempSync(join(tmpdir(), "starci-uat-"))
    mkdirSync(join(root, ".starcistacks", "uat"), { recursive: true })
    writeFileSync(join(root, ".starcistacks", "uat", "sign-in.yaml"), journey)
    return root
}

const refused = (code: string) => (error: unknown) => error instanceof Refusal && error.code === code

void test("a journey is read with its two default widths; one that is absent, named by a path or of another form is refused", () => {
    const root = appWith(JOURNEY)
    const journey = readJourney(root, "sign-in")
    assert.deepEqual(journey.widths, [390, 1440])
    assert.deepEqual(journey.steps[0], { do: "Open the front page." })
    assert.throws(() => readJourney(root, "pay"), refused("UAT_JOURNEY_UNKNOWN"))
    assert.throws(() => readJourney(root, "../uat/sign-in"), refused("UAT_JOURNEY_UNKNOWN"))
    assert.throws(() => readJourney(appWith("name: Sign in\n"), "sign-in"), refused("UAT_JOURNEY_INVALID"))
    assert.throws(() => readJourney(appWith(`${JOURNEY}password: x\n`), "sign-in"), refused("UAT_JOURNEY_INVALID"))
})

void test("a result copies the words of the journey, takes each picture by its name, and calls nothing passed that nobody has looked at", () => {
    const journey = readJourney(appWith(JOURNEY), "sign-in")
    const result = parse(walkResult(FACTS, journey, ["02-390.png", "other.png"])) as Record<string, unknown>
    assert.equal(result.verdict, "skipped")
    assert.equal(result.by, null)
    assert.deepEqual([result.env, result.base], ["dev", "local"])
    assert.deepEqual(result.account, ["SHOP_UAT_EMAIL", "SHOP_UAT_PASSWORD"])
    assert.deepEqual(result.receipt, FACTS.receipt)
    assert.deepEqual(result.steps, [
        { do: "Open the front page.", at: [{ width: 390, verdict: "skipped", seen: null, picture: null }, { width: 1440, verdict: "skipped", seen: null, picture: null }] },
        { do: "Sign in.", see: "The name of the buyer stands in the bar.", at: [{ width: 390, verdict: "skipped", seen: null, picture: "02-390.png" }, { width: 1440, verdict: "skipped", seen: null, picture: null }] },
    ])
})

void test("a script that walks no journey has no step, and its exit is its verdict", () => {
    const facts = { ...FACTS, journey: null, forwarded: false }
    const passed = parse(walkResult(facts, undefined, [])) as Record<string, unknown>
    assert.deepEqual([passed.journey, passed.verdict, passed.steps, passed.env, passed.base], [null, "passed", [], null, null])
    const failed = parse(walkResult({ ...facts, receipt: { ...FACTS.receipt, exitCode: 1 } }, undefined, [])) as Record<string, unknown>
    assert.equal(failed.verdict, "failed")
})

void test("a new run drops all but the newest of its journey, never one of a release, and touches no folder that is not a run", async () => {
    const names = ["20261221T000000Z", "20261225T000000Z", "20261222T000000Z", "20261224T000000Z", "20261223T000000Z", "notes"]
    const released = (name: string): Promise<boolean> => Promise.resolve(name === "20261221T000000Z")
    assert.deepEqual(await runsToDrop(names, 3, released), ["20261222T000000Z"])
    assert.deepEqual(await runsToDrop(names.slice(0, 3), 3, released), [])
    assert.equal(loadUat().keepRuns, 3)
})

void test("a run gets a folder of its own, and its commit is read back from its result", () => {
    const folder = join(mkdtempSync(join(tmpdir(), "starci-uat-")), "sign-in", "20261225T010203Z")
    makeRunFolder(folder)
    assert.throws(() => { makeRunFolder(folder) }, refused("UAT_RUN_EXISTS"))
    assert.equal(commitOfRun(folder), undefined)
    writeResult(folder, walkResult(FACTS, undefined, []))
    assert.equal(commitOfRun(folder), COMMIT)
})
