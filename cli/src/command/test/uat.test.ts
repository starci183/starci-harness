// What a walk is handed (contexts/code/test.md): the seeded account of a dev unit opened from custody, never one of staging or prod, and no value in what the run leaves.
import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { Refusal } from "../../shared/errors.js"
import { cleanRun } from "../../shared/testing/uat.js"
import type { OpenMember } from "./account.js"
import { handedOf } from "./uat.js"

const VALUE = 'se"ed & 1/2'
const ACCOUNT = ["STARCI_SPEC_UAT_PASSWORD"]
const [KEY = ""] = ACCOUNT

const appWith = (unit: string): string => {
    const root = mkdtempSync(join(tmpdir(), "starci-uat-"))
    mkdirSync(join(root, "fe", "gallery"), { recursive: true })
    mkdirSync(join(root, ".starcistacks", unit, "secrets"), { recursive: true })
    writeFileSync(join(root, ".starcistacks", unit, "secrets", "seed.enc.yaml"), "sealed: true\n")
    const signIn = { path: "/auth/login", email: "owner@seed.example.test", password: { member: "seed", key: KEY } }
    writeFileSync(join(root, "fe", "gallery", "look.json"), JSON.stringify({ schema: "starci/app-look", envs: { [unit]: { web: "http://localhost:3000", api: "http://localhost:3001", signIn } } }))
    return root
}

const custody = (): { open: OpenMember; opened: string[] } => {
    const opened: string[] = []
    return { opened, open: (_root, file) => { opened.push(file); return Promise.resolve({ [KEY]: `${VALUE}\n`, OTHER: "other" }) } }
}

const refusalOf = async (asked: Promise<unknown>): Promise<Refusal> => {
    const error: unknown = await asked.then(() => undefined, (reason: unknown) => reason)
    assert.ok(error instanceof Refusal, String(error))
    return error
}

void test("a dev unit's sealed account is opened under the name the journey gives, and stands in no name list and no environment of this process", async () => {
    const { open, opened } = custody()
    const root = appWith("dev/app")
    const handed = await handedOf(root, () => "dev/app", ACCOUNT, ACCOUNT, open)
    assert.deepEqual(handed.names, ACCOUNT)
    assert.deepEqual(handed.opened, { [KEY]: VALUE })
    assert.deepEqual(opened, [join(root, ".starcistacks", "dev/app", "secrets", "seed.enc.yaml")])
    assert.equal(process.env[KEY], undefined)
})

void test("the account of staging and of prod stays sealed: nothing is opened", async () => {
    for (const unit of ["staging/app", "prod/app"]) {
        const { open, opened } = custody()
        const refusal = await refusalOf(handedOf(appWith(unit), () => unit, ACCOUNT, ACCOUNT, open))
        assert.equal(refusal.code, "ACCOUNT_DEV_ONLY")
        assert.deepEqual(opened, [])
    }
})

void test("a value the shell sets is taken from there, and nothing is opened", async (t) => {
    process.env[KEY] = "from-the-shell"
    t.after(() => { Reflect.deleteProperty(process.env, KEY) })
    const { open, opened } = custody()
    const handed = await handedOf(appWith("dev/app"), () => "dev/app", ACCOUNT, ACCOUNT, open)
    assert.deepEqual([handed.opened, opened], [{}, []])
    assert.equal(handed.clean("typed from-the-shell"), "typed [redacted:custody]")
})

void test("a name that is neither set nor sealed is refused by its name, also a sealed one the journey does not name", async () => {
    const { open, opened } = custody()
    const root = appWith("dev/app")
    const unknown = await refusalOf(handedOf(root, () => "dev/app", ["STARCI_SPEC_UAT_OTHER"], ["STARCI_SPEC_UAT_OTHER"], open))
    assert.equal(unknown.code, "UAT_ENV_MISSING")
    assert.match(unknown.message, /STARCI_SPEC_UAT_OTHER/)
    assert.equal((await refusalOf(handedOf(root, () => "dev/app", [], ACCOUNT, open))).code, "UAT_ENV_MISSING")
    assert.deepEqual(opened, [])
})

void test("a value that shows up in the console lines of a page, in a request or in a file name does not stay in the run", async () => {
    const { clean } = await handedOf(appWith("dev/app"), () => "dev/app", ACCOUNT, ACCOUNT, custody().open)
    const folder = mkdtempSync(join(tmpdir(), "starci-uat-run-"))
    writeFileSync(join(folder, "03-error.txt"), [`console: sign in with ${VALUE} failed`, `console: ${JSON.stringify({ password: VALUE })}`, `GET /login?p=${encodeURIComponent(VALUE)} 401`, `GET /login?${new URLSearchParams({ p: VALUE }).toString()} 401`].join("\n"))
    writeFileSync(join(folder, "03-390.png"), "picture")
    mkdirSync(join(folder, `x${encodeURIComponent(VALUE)}`))
    writeFileSync(join(folder, `x${encodeURIComponent(VALUE)}`, `${encodeURIComponent(VALUE)}.png`), "picture")
    cleanRun(folder, clean)
    assert.equal(readFileSync(join(folder, "03-error.txt"), "utf8"), [
        "console: sign in with [redacted:custody] failed",
        'console: {"password":"[redacted:custody]"}',
        "GET /login?p=[redacted:custody] 401",
        "GET /login?p=[redacted:custody] 401",
    ].join("\n"))
    assert.deepEqual(readdirSync(folder, { recursive: true }).map(String).map((name) => name.replaceAll("\\", "/")).sort((left, right) => left.localeCompare(right)), ["03-390.png", "03-error.txt", "x_redacted_custody_", "x_redacted_custody_/_redacted_custody_.png"])
})
