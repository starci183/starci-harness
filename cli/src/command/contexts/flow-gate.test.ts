import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import test from "node:test"
import { readFlowTree } from "../../shared/flow-tree.js"
import { readTruthTree } from "../../shared/truth-tree.js"
import { defineVerb } from "../../shared/verb.js"
import type { AnyVerb } from "../../shared/verb.js"
import { judgeFlows } from "./flow-gate.js"

const GRANT = defineVerb({
    path: ["vps", "grant"],
    summary: "x",
    effect: "read",
    roles: ["owner"],
    schema: "starci/x",
    flags: {
        id: { kind: "string", required: true, positional: true, summary: "x" },
        app: { kind: "string", required: true, summary: "x" },
        service: { kind: "string", summary: "x" },
        execute: { kind: "boolean", summary: "x" },
    },
    run: () => Promise.resolve({ data: {}, message: "" }),
})
const APP = defineVerb({ path: ["app", "db"], summary: "x", effect: "read", roles: ["owner"], schema: "starci/x", forward: true, flags: { args: { kind: "rest", summary: "x" } }, run: () => Promise.resolve({ data: {}, message: "" }) })
/** A command whose need of one flag hangs on the value of another. */
const RUN = defineVerb({
    path: ["npm", "run"],
    summary: "x",
    effect: "read",
    roles: ["owner"],
    schema: "starci/x",
    flags: { script: { kind: "string", required: true, positional: true, summary: "x" }, args: { kind: "rest", summary: "x" }, kind: { kind: "string", summary: "x" } },
    demands: ({ script, kind }) => (script !== "build" && kind === undefined ? `"${String(script)}" needs --kind` : undefined),
    run: () => Promise.resolve({ data: {}, message: "" }),
})
const EXEC = defineVerb({ path: ["npm", "exec"], summary: "x", effect: "read", roles: ["owner"], schema: "starci/x", flags: { command: { kind: "rest", required: true, summary: "x" } }, run: () => Promise.resolve({ data: {}, message: "" }) })
const VERBS = [GRANT, APP, RUN, EXEC] as unknown as readonly AnyVerb[]

/** What the gate says of the commands of one text, in a flow or in a truth of harness/cli/. */
const said = (text: string, file = "flows/one.yaml"): string[] => {
    const root = mkdtempSync(join(tmpdir(), "flows-"))
    try {
        const files: Record<string, string> = {
            "contexts/harness/about.yaml": "holds: the harness\n",
            "contexts/harness/note.yaml": "ask: What is a note?\nanswer: A line.\n",
        }
        files[file] = file.startsWith("flows/")
            ? `when: you work\npaths: ["**"]\nguideline:\n  - { know: what a note is, where: harness, missing: stop }\nsteps:\n  - do: ${JSON.stringify(text)}\n`
            : `ask: What is it?\nanswer: ${JSON.stringify(text)}\n`
        for (const [path, content] of Object.entries(files)) {
            mkdirSync(dirname(join(root, path)), { recursive: true })
            writeFileSync(join(root, path), content)
        }
        const knowledge = join(root, "contexts")
        const flows = readFlowTree(root)
        assert.deepEqual(flows.faults, [])
        return judgeFlows(knowledge, readTruthTree(knowledge), flows, VERBS).filter(({ kind }) => kind === "command-unknown").map(({ detail }) => detail)
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
}

const refused = (text: string, ...says: readonly RegExp[]): void => {
    const found = said(text)
    assert.equal(found.length, says.length, `${text}: ${JSON.stringify(found)}`)
    for (const [at, one] of says.entries()) assert.match(found[at] ?? "", one)
}

void test("a call gives its command what the command's flags demand", () => {
    refused("`starci vps grant`", /needs <id>/, /needs --app/)
    refused("`starci vps grant --app <path>`", /needs <id>/)
    refused("`starci vps grant <id> --execute`", /needs --app/)
    refused("`starci vps grant <id> --app --execute`", /needs a value after --app/)
    refused("`starci vps grant <id> --app <path> now`", /has no place for now/)
    refused("`starci npm exec eslint --fix`", /has no --fix/)
    refused("`starci npm exec`", /needs <command>/)
    for (const right of ["`starci vps grant <the server> --app=<path> [--service <name>] --execute`", "`starci vps grant <id> --json --cwd <dir> --app <path>`", "`starci npm run build -- --watch`"]) refused(right)
})

void test("a call gives what the command's own `demands` asks for, unless a name to fill in stands there", () => {
    refused("`starci npm run codegen`", /"codegen" needs --kind/)
    for (const right of ["`starci npm run codegen --kind build`", "`starci npm run <script>`", "`starci npm run codegen --kind <kind>`"]) refused(right)
})

void test("a truth of the CLI may say the bare name of a command, and the arguments of a forwarded one are not read", () => {
    const own = "contexts/harness/cli/one.yaml"
    assert.deepEqual(said("`starci vps grant` gives access", own), [])
    assert.equal(said("`starci vps grant <id>` gives access", own).length, 1)
    refused("`starci app db restore --anything`")
})
