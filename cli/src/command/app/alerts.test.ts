// `starci app alerts --env <env>`: the app's own alert bot (contexts/machine/monitoring/alert-bot.yaml), never the harness bot. The Bot API is a mock
// fetch and the sealed store a fixture; no real Telegram call, no sops. Built with the CLI, run by `npm test`.
import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { loadTelegram } from "../../shared/integration/telegram.js"
import { setupAlerts, setYamlPreserving, startLine } from "./alerts.js"
import type { AlertSetupSeams } from "./alerts.js"

const TOKEN = "123456:fixture-alert-bot"

/** An app with environments.prod/app.monitoring.alerts.telegram.member = alerts, its member sealed (fixture text). */
const app = (t: { after: (fn: () => void) => void }, declared = true): string => {
    const root = mkdtempSync(join(tmpdir(), "starci-app-alerts-"))
    t.after(() => {
        rmSync(root, { recursive: true, force: true })
    })
    mkdirSync(join(root, ".starcistacks", "prod/app", "secrets"), { recursive: true })
    writeFileSync(join(root, "hfs.json"), JSON.stringify({ project: "fixture" }))
    writeFileSync(join(root, ".starcistacks", "application-stacks.yaml"), `environments:\n  prod/app:\n    runtime: docker-swarm\n${declared ? "    monitoring:\n      alerts: {telegram: {member: alerts}}\n" : ""}`)
    writeFileSync(join(root, ".starcistacks", "prod/app", "secrets", "alerts.enc.yaml"), "ALERTS_TELEGRAM_BOT_TOKEN: ENC[fixture]\nsops: {}\n")
    return root
}

/** The setup's seams: a prompt answering `typed`, a seal recording what it seals, a store that opens or not, and getMe answering `nivo_alerts_bot`. */
const setupSeams = (typed: string, opens: boolean): AlertSetupSeams & { readonly sealedTokens: string[]; readonly prompts: string[] } => {
    const sealedTokens: string[] = []
    const prompts: string[] = []
    const fetcher = ((input: string | URL | Request) => {
        const url = input instanceof Request ? input.url : input.toString()
        const ok = url.includes("/bot123456:fixture-alert-bot/getMe")
        return Promise.resolve(new Response(JSON.stringify(ok ? { ok: true, result: { id: 1, is_bot: true, username: "nivo_alerts_bot" } } : { ok: false, error_code: 401, description: "Unauthorized" }), { status: ok ? 200 : 401 }))
    }) as typeof fetch
    return {
        prompt: (label) => { prompts.push(label); return Promise.resolve(typed) },
        sealToken: (_member, token) => { sealedTokens.push(token); return Promise.resolve() },
        open: () => { if (!opens) throw new Error("no identity opens it"); return { ALERTS_TELEGRAM_BOT_TOKEN: TOKEN } },
        fetcher,
        config: loadTelegram(join(tmpdir(), "starci-no-override")),
        sealedTokens,
        prompts,
    }
}

void test("setup writes the owner username beside the member, asks no token the member holds, and works with a member this machine cannot open", async (t) => {
    const root = app(t)
    const file = join(root, ".starcistacks", "application-stacks.yaml")
    const locked = setupSeams("", false)
    const done = await setupAlerts(root, "prod/app", { owner: "@StarCi183", token: false }, locked)
    assert.deepEqual(done, { member: "alerts", owner: "@StarCi183", bot: null, tokenSealed: false, configChanged: true })
    assert.deepEqual(locked.prompts, [], "the member holds the token: nothing is asked, nothing is opened to write the username")
    assert.match(readFileSync(file, "utf8"), /alerts: \{telegram: \{member: alerts, owner: "@StarCi183"\}\}/)
    assert.equal(startLine(done, "fixture", "prod/app"), "Mở bot cảnh báo của fixture prod/app và bấm Start (từ tài khoản @StarCi183).")
    const again = await setupAlerts(root, "prod/app", { token: false }, setupSeams("", true))
    assert.equal(again.configChanged, false, "the owner is kept from the config")
    assert.equal(startLine(again, "fixture", "prod/app"), "Mở bot @nivo_alerts_bot và bấm Start (từ tài khoản @StarCi183).")
})

void test("setup asks the token at the prompt when the member lacks it, checks it with getMe before sealing, and refuses a bad owner or a rejected token", async (t) => {
    const root = app(t, false)
    rmSync(join(root, ".starcistacks", "prod/app", "secrets", "alerts.enc.yaml"))
    const typed = setupSeams(` ${TOKEN}\n`, false)
    const done = await setupAlerts(root, "prod/app", { owner: "starci183", token: false }, typed)
    assert.deepEqual([done.bot, done.tokenSealed, done.owner], ["nivo_alerts_bot", true, "@starci183"])
    assert.deepEqual(typed.sealedTokens, [TOKEN])
    assert.match(readFileSync(join(root, ".starcistacks", "application-stacks.yaml"), "utf8"), /monitoring:\n {6}alerts:\n {8}telegram:\n {10}member: alerts\n {10}owner: "@starci183"/)
    const wrong = setupSeams("999:wrong", false)
    await assert.rejects(setupAlerts(root, "prod/app", { token: true }, wrong), /TELEGRAM_TOKEN_REJECTED|401/)
    assert.deepEqual(wrong.sealedTokens, [], "a rejected token is never sealed")
    await assert.rejects(setupAlerts(root, "prod/app", { owner: "@ab", token: false }, typed), /no Telegram username/)
    await assert.rejects(setupAlerts(app(t, false), "prod/app", { token: false }, typed), /pass --owner/)
    await assert.rejects(setupAlerts(root, "nowhere", { owner: "@starci183", token: false }, typed), /environments\.nowhere is not declared/)
})

void test("a YAML edit keeps every other line as written, flow maps padded or not", () => {
    const text = "# head\nsides: {be: true}\nenvironments:\n  prod/app:\n    ports: { web: 3200 }\n    deploy: {stack: s}  # kept\n"
    assert.equal(setYamlPreserving(text, ["environments", "prod/app", "monitoring", "alerts", "telegram", "owner"], "@x_owner"), text.replace("  # kept\n", "  # kept\n    monitoring:\n      alerts:\n        telegram:\n          owner: \"@x_owner\"\n"))
})
