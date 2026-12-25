// What the ops cluster gets (charts/monitor with values.k3s-ops.yaml), read as files, no cluster: nothing may push to the centre and be watched
// by nobody. A sender with a fixed token needs the Secret that holds it, a first-party app an alert stack and a watched address, and an alert
// with no bot must read as not delivered and be counted on a board. An app's own rules are handed over per stack (prometheus.appRules).
import assert from "node:assert/strict"
import { readdirSync, readFileSync } from "node:fs"
import path from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"
import { parse } from "yaml"

const chart = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../../charts/monitor")

interface App {
    readonly fixed?: readonly string[]
    readonly machine?: boolean
    readonly alertStack?: string
}
interface Centre {
    readonly apps: Readonly<Record<string, App>>
    readonly secret: string
    readonly targets: readonly { readonly url: string; readonly stack?: string }[]
    readonly botEnabled: boolean
    readonly botStacks: readonly string[]
    readonly silentReceiver: string
    /** The stacks an app hands rules over for. */
    readonly ruleStacks: readonly string[]
    /** Whether a board counts the alerts nobody was told about. */
    readonly silentBoard: boolean
}

const yaml = (file: string): unknown => parse(readFileSync(path.join(chart, file), "utf8"))

interface Values {
    door?: { apps?: Record<string, App>; existingSecret?: string }
    blackbox?: { targets?: Centre["targets"] }
    bot?: { enabled?: boolean; bots?: { stack: string }[] }
    prometheus?: { appRules?: Record<string, unknown> }
}

// Helm's merge: a map merges key by key, a list of the ops values replaces the default one.
const centre = (): Centre => {
    const registry = (yaml("files/ingest.yaml") as { apps: Record<string, App> }).apps
    const defaults = yaml("values.yaml") as Values
    const ops = yaml("values.k3s-ops.yaml") as Values
    const apps: Record<string, App> = { ...registry }
    for (const [id, app] of Object.entries(ops.door?.apps ?? {})) apps[id] = { ...apps[id], ...app }
    // The receiver of an alert no bot takes: the root route's, in the chart's Alertmanager config.
    const silentReceiver = /^ {2}receiver: (\S+)$/mu.exec(readFileSync(path.join(chart, "files/alertmanager.yml"), "utf8"))?.[1] ?? ""
    return {
        apps,
        secret: ops.door?.existingSecret ?? defaults.door?.existingSecret ?? "",
        targets: ops.blackbox?.targets ?? defaults.blackbox?.targets ?? [],
        botEnabled: ops.bot?.enabled ?? defaults.bot?.enabled ?? false,
        botStacks: (ops.bot?.bots ?? defaults.bot?.bots ?? []).map((bot) => bot.stack),
        silentReceiver,
        // Handed at install: by a values file, or by the README's --set-file command.
        ruleStacks: [
            ...new Set([
                ...Object.keys({ ...defaults.prometheus?.appRules, ...ops.prometheus?.appRules }),
                ...[...readFileSync(path.join(chart, "README.md"), "utf8").matchAll(/prometheus\.appRules\.([a-z0-9-]+)=/g)].map((found) => found[1] ?? ""),
            ]),
        ],
        silentBoard: readdirSync(path.join(chart, "files/grafana/dashboards")).some((file) => readFileSync(path.join(chart, "files/grafana/dashboards", file), "utf8").includes("no-receiver")),
    }
}

const unheard = (of: Centre): string[] => {
    const problems: string[] = []
    const stacks = new Set<string>()
    for (const [id, app] of Object.entries(of.apps)) {
        if ((app.fixed ?? []).length === 0) continue
        if (of.secret === "") problems.push(`${id} pushes with a fixed token and door.existingSecret names no Secret`)
        if (app.machine === true) continue
        if (app.alertStack === undefined) problems.push(`${id} pushes and names no alertStack, so its alerts have no receiver`)
        else {
            stacks.add(app.alertStack)
            if (!of.targets.some((target) => target.stack === app.alertStack)) problems.push(`${id} pushes and no address of ${app.alertStack} is watched`)
        }
    }
    for (const target of of.targets) {
        if (target.stack === undefined) problems.push(`the watched address ${target.url} names no stack, so its alert has no receiver`)
        else stacks.add(target.stack)
    }
    for (const stack of of.ruleStacks) if (!stacks.has(stack)) problems.push(`rules are handed over for ${stack}, which no sender and no watched address declares`)
    for (const stack of of.ruleStacks) stacks.add(stack)
    if (!of.silentBoard) problems.push("no board counts the alerts nobody was told about")
    if (of.botEnabled) for (const stack of stacks) if (!of.botStacks.includes(stack)) problems.push(`the bot is on and carries no alert of ${stack}`)
    if (of.silentReceiver !== "no-receiver") problems.push(`an alert with no bot goes to "${of.silentReceiver}", which does not read as not delivered`)
    return problems
}

void test("what the ops cluster gets hears everything that pushes to it", () => {
    assert.deepEqual(unheard(centre()), [])
})

void test("a sender without a token, a receiver or a watched address is named", () => {
    const silent: Centre = {
        apps: { shop: { fixed: ["prod"] }, mail: { fixed: ["prod"], alertStack: "mail-production" }, host: { fixed: ["h1"], machine: true } },
        secret: "",
        targets: [{ url: "https://example.org/" }],
        botEnabled: true,
        botStacks: [],
        silentReceiver: "held",
        ruleStacks: ["web-production"],
        silentBoard: false,
    }
    assert.deepEqual(unheard(silent), [
        "shop pushes with a fixed token and door.existingSecret names no Secret",
        "shop pushes and names no alertStack, so its alerts have no receiver",
        "mail pushes with a fixed token and door.existingSecret names no Secret",
        "mail pushes and no address of mail-production is watched",
        "host pushes with a fixed token and door.existingSecret names no Secret",
        "the watched address https://example.org/ names no stack, so its alert has no receiver",
        "rules are handed over for web-production, which no sender and no watched address declares",
        "no board counts the alerts nobody was told about",
        "the bot is on and carries no alert of mail-production",
        "the bot is on and carries no alert of web-production",
        'an alert with no bot goes to "held", which does not read as not delivered',
    ])
})
