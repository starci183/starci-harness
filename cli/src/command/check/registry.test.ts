// The structure of the CLI as the registry shows it (contexts/harness/cli/): every command sits in the group its first word names (contexts/harness/cli/group.yaml), none only
// reads (contexts/harness/cli/reading.yaml), none has a second or an old name (contexts/harness/cli/one-name.yaml), none is named after migrating or syncing code (contexts/harness/cli/app-code.yaml), and
// the ones that break a rule today are named in contexts/harness/cli/structure-exceptions.yaml, a list that only shrinks. The first specs judge the real registry; the others show each rule catching its violation. Built with the CLI, run by `npm test`.
import assert from "node:assert/strict"
import { existsSync, readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import test from "node:test"
import { parse } from "yaml"
import { z } from "zod"
import { compilePattern, loadShapeManifest } from "../../core/check/shape-manifest.js"
import { ALL_VERBS } from "../../registry.js"
import { spellingOf } from "../../shared/verb.js"
import type { AnyVerb } from "../../shared/verb.js"
import { truthData } from "../../shared/truth-data.js"

const DIST = fileURLToPath(new URL("../../", import.meta.url))
const ROOT = fileURLToPath(new URL("../../../../", import.meta.url))

/** A command and the file that defines it, relative to cli/src. */
interface Command {
    readonly verb: AnyVerb
    readonly file: string
}

interface Finding {
    readonly rule: string
    /** The command, or its flag (`check --release`): what an exception names. */
    readonly subject: string
    readonly text: string
}

/** The commands whose only answer is the CLI itself: no file, git or docker can give it. */
const ABOUT_ITSELF = new Set(["version", "explain"])

/** A text that offers an old or a second spelling. */
const OLD_NAME = /\bdeprecated\b|\blegacy\b|\brenamed\b|\bformerly\b|\bold (?:name|spelling)\b|\balias(?:es)? (?:of|for)\b|\bthe same as (?:--|starci )/i

const manifest = loadShapeManifest(ROOT)

/** Whether contexts/hfs/harness-slot/never.cli-group.yaml lets command/ hold this file: the one list of the groups. */
const mayHold = (file: string): boolean => {
    const slot = manifest.slots.find((entry) => entry.id === "never.cli-group")
    assert.ok(slot, "contexts/hfs/harness-slot/ holds never.cli-group")
    return (slot.except ?? []).some((pattern) => compilePattern(pattern).regex.test(`cli/src/${file}`))
}

const placeProblem = ({ verb, file }: Command): string | undefined => {
    const [first, ...words] = verb.path
    const homes = words.length === 0 ? [`command/${first}.ts`, `command/${first}/${first}.ts`] : [`command/${first}/${words.join("-")}.ts`]
    if (!homes.some(mayHold)) return `"${first}" is no command group. Name the command after the group it belongs to; a new group is the owner's word (contexts/harness/cli/structure-change.yaml, contexts/update/harness/add-command-or-flag.yaml)`
    const folder = /^command\/([^/]+?)(?:\.ts$|\/)/.exec(file)?.[1]
    return folder === undefined || folder === first ? undefined : `its file lies in command/${folder}/. Move it to command/${first}/, or give the command the name of its group (contexts/update/harness/add-command-or-flag.yaml)`
}

const oldNames = (command: string, verb: AnyVerb): Finding[] =>
    [[command, verb.summary] as const, ...Object.entries(verb.flags).map(([flag, spec]) => [`${command} --${flag}`, spec.summary] as const)]
        .filter(([, summary]) => OLD_NAME.test(summary))
        .map(([subject]) => ({ rule: "contexts/harness/cli/one-name.yaml", subject, text: "its help offers an old or second spelling. Keep one name and delete the other with every use of it, in this change (contexts/update/harness/remove-or-rename.yaml)" }))

/** `migrate` or `sync` as a word of a name, `sync-runner` included; `async` is another word. */
const REWRITES = /(?:^|[ -])(?:migrate|sync)(?=$|[ -])/

/** The commands named so that change a database and no code; `app db migrate` is an action behind `app db`, which packages/hfs/src/main.spec.mts holds. */
const NOT_CODE = new Set(["db migrate"])

const rewriteNames = (command: string, verb: AnyVerb): Finding[] =>
    [command, ...Object.keys(verb.flags).map((flag) => `${command} --${flag}`)]
        .filter((subject, index) => !NOT_CODE.has(command) && REWRITES.test(index === 0 ? subject : subject.slice(command.length + 3)))
        .map((subject) => ({ rule: "contexts/harness/cli/app-code.yaml", subject, text: "no command migrates or syncs code. Let a check show the lines expected and found, and the agent edits the file; name a command that does something else after what it does (contexts/update/harness/change-rule.yaml)" }))

/** What breaks contexts/harness/cli/group.yaml, reading.yaml, one-name.yaml and app-code.yaml in a registry. */
const judge = (commands: readonly Command[]): Finding[] =>
    commands.flatMap((command, index) => {
        const { verb } = command
        const subject = spellingOf(verb)
        const place = placeProblem(command)
        const twin = commands.slice(0, index).find((other) => spellingOf(other.verb) === subject || other.verb.schema === verb.schema || other.verb.run === verb.run)
        return [
            ...(place === undefined ? [] : [{ rule: "contexts/harness/cli/group.yaml", subject, text: place }]),
            ...(verb.effect !== "read" || verb.judges === true || ABOUT_ITSELF.has(subject)
                ? []
                : [{ rule: "contexts/harness/cli/reading.yaml", subject, text: "it only reads. Read the file, git, gh, docker or the state database directly and drop the command; if something red makes it exit 1 it is a check: say judges: true (contexts/update/harness/add-command-or-flag.yaml)" }]),
            ...(twin === undefined ? [] : [{ rule: "contexts/harness/cli/one-name.yaml", subject, text: `it is a second name of "${spellingOf(twin.verb)}" (the same spelling, handler or json schema). Keep one and delete the other (contexts/update/harness/remove-or-rename.yaml)` }]),
            ...oldNames(subject, verb),
            ...rewriteNames(subject, verb),
        ]
    })

const exceptionsSchema = z.strictObject({
    until: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    owner: z.string().min(1),
    exceptions: z.array(z.strictObject({ rule: z.string().regex(/^contexts\/harness\/cli\/[a-z-]+\.yaml$/), why: z.string().min(10), commands: z.array(z.string().min(1)).min(1) })),
})

type Exceptions = z.infer<typeof exceptionsSchema>

/** What is red: a finding no exception names, an exception that names nothing red, and any exception past its date. */
const outcome = (commands: readonly Command[], listed: Exceptions, today: string): string[] => {
    const findings = judge(commands)
    // An orchestrator that still does the work itself is known by name only: it is done with when its definition says orchestrator, which the lint rule then holds it to.
    const undone = commands.filter(({ verb }) => verb.orchestrator !== true).map(({ verb }) => `contexts/harness/cli/tool-or-orchestrator.yaml ${spellingOf(verb)}`)
    const known = new Set([...findings.map((finding) => `${finding.rule} ${finding.subject}`), ...undone])
    const excepted = listed.exceptions.flatMap((entry) => entry.commands.map((command) => `${entry.rule} ${command}`))
    return [
        ...findings.filter((finding) => !excepted.includes(`${finding.rule} ${finding.subject}`)).map((finding) => `${finding.rule}: starci ${finding.subject}: ${finding.text}`),
        ...excepted.filter((key) => !known.has(key)).map((key) => `${key} is no exception any more: delete it from contexts/harness/cli/structure-exceptions.yaml`),
        ...excepted.filter((key, index) => excepted.indexOf(key) !== index).map((key) => `${key} is named twice in contexts/harness/cli/structure-exceptions.yaml`),
        ...(listed.until < today ? [`the exceptions of contexts/harness/cli/structure-exceptions.yaml ran out on ${listed.until} (${listed.owner}): ${excepted.join(", ")}`] : []),
    ]
}

/** Every command of the registry with the file it is imported from, read from the registry's own imports. */
const registered = async (): Promise<Command[]> => {
    const files = [...readFileSync(join(DIST, "registry.js"), "utf8").matchAll(/from "\.\/((?:command|core)\/[^"]+)\.js"/g)].map((match) => match[1] ?? "")
    const owners = new Map<unknown, string>()
    for (const file of files) {
        const module = (await import(pathToFileURL(join(DIST, `${file}.js`)).href)) as Record<string, unknown>
        for (const value of Object.values(module)) if (typeof value === "object" && value !== null) owners.set(value, `${file}.ts`)
    }
    return ALL_VERBS.map((verb) => {
        const file = owners.get(verb)
        assert.ok(file, `registry.ts imports starci ${spellingOf(verb)} from the file that defines it`)
        return { verb, file }
    })
}

const readExceptions = (): Exceptions => truthData(exceptionsSchema).parse(parse(readFileSync(join(ROOT, "contexts", "harness", "cli", "structure-exceptions.yaml"), "utf8")))

void test("the registry holds the structure, outside the exceptions contexts/harness/cli/structure-exceptions.yaml names", async () => {
    assert.deepEqual(outcome(await registered(), readExceptions(), new Date().toISOString().slice(0, 10)), [])
})

void test("every folder of command/ is the first word of a command", () => {
    const folders = readdirSync(join(DIST, "command"), { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name)
    assert.deepEqual(folders.filter((folder) => !ALL_VERBS.some((verb) => verb.path[0] === folder)), [])
    assert.ok(existsSync(join(DIST, "command", "check")))
})

const verbOf = (path: AnyVerb["path"], over: Partial<AnyVerb> = {}): AnyVerb => ({ path, summary: "does one thing", effect: "local-write", roles: [], schema: `starci/${path.join("-")}`, flags: {}, run: () => Promise.reject(new Error("never run")), ...over })
const at = (file: string, verb: AnyVerb): Command => ({ file, verb })
const none: Exceptions = { until: "2099-01-01", owner: "spec", exceptions: [] }
const red = (commands: readonly Command[], listed: Exceptions = none, today = "2026-12-24"): string[] => outcome(commands, listed, today)

void test("contexts/harness/cli/group.yaml: a command sits in the folder of its first word, and that word is a group", () => {
    assert.deepEqual(red([at("command/npm/ci.ts", verbOf(["npm", "ci"])), at("command/check/check.ts", verbOf(["check"])), at("command/version.ts", verbOf(["version"]))]), [])
    assert.match(red([at("command/npm/ci.ts", verbOf(["docker", "build"]))]).join(), /^contexts\/harness\/cli\/group\.yaml: starci docker build: its file lies in command\/npm\/\. Move it to command\/docker\//)
    assert.match(red([at("core/deps/check.ts", verbOf(["deps", "check"]))]).join(), /^contexts\/harness\/cli\/group\.yaml: starci deps check: "deps" is no command group/)
    assert.match(red([at("command/lint.ts", verbOf(["lint"]))]).join(), /^contexts\/harness\/cli\/group\.yaml: starci lint: "lint" is no command group/)
})

void test("contexts/harness/cli/reading.yaml: a command that only reads is red; a check, a change and the CLI's word about itself are not", () => {
    assert.match(red([at("command/host/status.ts", verbOf(["host", "status"], { effect: "read" }))]).join(), /^contexts\/harness\/cli\/reading\.yaml: starci host status: it only reads\. Read the file, git, gh, docker/)
    assert.deepEqual(red([at("command/check/pins.ts", verbOf(["check", "pins"], { effect: "read", judges: true })), at("command/version.ts", verbOf(["version"], { effect: "read" })), at("command/host/up.ts", verbOf(["host", "up"], { effect: "host" }))]), [])
})

void test("contexts/harness/cli/one-name.yaml: a second name of a command and a help text that offers an old one are red", () => {
    const check = verbOf(["check"])
    const twin = at("command/release/gate.ts", { ...check, path: ["release", "gate"] })
    assert.match(red([at("command/check/check.ts", check), twin]).join(), /^contexts\/harness\/cli\/one-name\.yaml: starci release gate: it is a second name of "check"/)
    const flag = verbOf(["check"], { flags: { release: { kind: "boolean", summary: "the same as --level full" }, base: { kind: "string", summary: "the commit to compare with" } } })
    assert.match(red([at("command/check/check.ts", flag)]).join(), /^contexts\/harness\/cli\/one-name\.yaml: starci check --release: its help offers an old or second spelling/)
    assert.match(red([at("command/npm/ci.ts", verbOf(["npm", "ci"], { summary: "alias of npm install" }))]).join(), /^contexts\/harness\/cli\/one-name\.yaml: starci npm ci: /)
    assert.deepEqual(red([at("command/host/guard.ts", verbOf(["host", "guard"], { summary: "refuse npm ci, install and their aliases before they run" }))]), [])
})

void test("contexts/harness/cli/app-code.yaml: a command or a flag named migrate or sync is red; the migrations of a database are not", () => {
    assert.match(red([at("command/app/sync.ts", verbOf(["app", "sync"]))]).join(), /contexts\/harness\/cli\/app-code\.yaml: starci app sync: no command migrates or syncs code\. Let a check show the lines expected and found/)
    assert.match(red([at("command/lane/sync-runner.ts", verbOf(["lane", "sync-runner"]))]).join(), /contexts\/harness\/cli\/app-code\.yaml: starci lane sync-runner: /)
    const flag = verbOf(["check"], { flags: { migrate: { kind: "boolean", summary: "write the new form" }, async: { kind: "boolean", summary: "return at once" } } })
    assert.deepEqual(red([at("command/check/check.ts", flag)]).map((line) => line.split(" --migrate:")[0]), ["contexts/harness/cli/app-code.yaml: starci check"])
    assert.ok(!red([at("command/db/migrate.ts", verbOf(["db", "migrate"]))]).join().includes("contexts/harness/cli/app-code.yaml"))
})

void test("the exceptions only shrink: one that breaks nothing, one past its date and one named twice are red", () => {
    const reads = at("command/host/status.ts", verbOf(["host", "status"], { effect: "read" }))
    const listed: Exceptions = { ...none, exceptions: [{ rule: "contexts/harness/cli/reading.yaml", why: "goes with the move", commands: ["host status"] }] }
    assert.deepEqual(red([reads], listed), [])
    assert.deepEqual(red([], listed), ["contexts/harness/cli/reading.yaml host status is no exception any more: delete it from contexts/harness/cli/structure-exceptions.yaml"])
    assert.match(red([reads], { ...listed, until: "2026-12-23" }).join(), /^the exceptions of contexts\/harness\/cli\/structure-exceptions\.yaml ran out on 2026-12-23/)
    assert.deepEqual(red([reads], { ...listed, exceptions: [...listed.exceptions, ...listed.exceptions] }), ["contexts/harness/cli/reading.yaml host status is named twice in contexts/harness/cli/structure-exceptions.yaml"])
})

void test("contexts/harness/cli/tool-or-orchestrator.yaml: a command listed as an orchestrator to be leaves the list when its definition says orchestrator", () => {
    const listed: Exceptions = { ...none, exceptions: [{ rule: "contexts/harness/cli/tool-or-orchestrator.yaml", why: "becomes an orchestrator", commands: ["lane gate"] }] }
    assert.deepEqual(red([at("command/lane/gate.ts", verbOf(["lane", "gate"]))], listed), [])
    assert.deepEqual(red([at("command/lane/gate.ts", verbOf(["lane", "gate"], { orchestrator: true }))], listed), ["contexts/harness/cli/tool-or-orchestrator.yaml lane gate is no exception any more: delete it from contexts/harness/cli/structure-exceptions.yaml"])
})
