/**
 * Alertmanager's notifications as the monitor bot posts them, in Vietnamese. Alertmanager keeps the routing
 * (an app's alerts to its environment's receiver, a host alert to one receiver of every app once) and the grouping (one notification per
 * group, repeated at most every repeat_interval); with the bot on, each receiver is a webhook to the bot's slot instead of a telegram_config,
 * so the bot posts the group with its buttons: the related command, the chart, and for an app alert a silence of 1 hour, confirmed by an
 * admin. A resolved alert follows with how long it lasted.
 */
import { escapeHtml, fitMessage, formatDuration } from "./render.js"
import { asArray, asLabels, asString, at } from "./json.js"
import type { Scope } from "./queries.js"
import type { Button, Keyboard } from "./telegram.js"

/** One alert of Alertmanager's webhook payload (version 4). */
export interface WebhookAlert {
    readonly status: "firing" | "resolved"
    readonly labels: Readonly<Record<string, string>>
    readonly annotations: Readonly<Record<string, string>>
    readonly startsAt: string
    readonly endsAt: string
    readonly fingerprint?: string
}

/** Alertmanager's webhook payload, the fields the bot reads. */
export interface WebhookPayload {
    readonly status: "firing" | "resolved"
    readonly alerts: readonly WebhookAlert[]
    readonly groupLabels: Readonly<Record<string, string>>
}

/** Reads a webhook body; a body that is not Alertmanager's shape is refused. */
export const parsePayload = (text: string): WebhookPayload => {
    const raw: unknown = JSON.parse(text)
    if (at(raw, "version") !== "4" || !Array.isArray(at(raw, "alerts"))) throw new Error("the body is no Alertmanager webhook (version 4)")
    return {
        status: at(raw, "status") === "resolved" ? "resolved" : "firing",
        groupLabels: asLabels(at(raw, "groupLabels")),
        alerts: asArray(at(raw, "alerts")).map((alert): WebhookAlert => {
            const fingerprint = at(alert, "fingerprint")
            return {
                status: at(alert, "status") === "resolved" ? "resolved" : "firing",
                labels: asLabels(at(alert, "labels")),
                annotations: asLabels(at(alert, "annotations")),
                startsAt: asString(at(alert, "startsAt")),
                endsAt: asString(at(alert, "endsAt")),
                ...(typeof fingerprint === "string" ? { fingerprint } : {}),
            }
        }),
    }
}

/** What an alert is about: its emoji, the command that shows more of it, the chart command that draws it and the Grafana board that does. */
export const alertTopic = (labels: Readonly<Record<string, string>>): { readonly emoji: string; readonly command: string; readonly chart: string | null; readonly board: string } => {
    const name = labels.alertname ?? ""
    const app = (labels.stack ?? "") !== ""
    const logs = labels.service === undefined || !/^[\w.-]{1,32}$/.test(labels.service) ? "/svc" : `/logs ${labels.service} 1h`
    if (name.startsWith("Host")) {
        if (name.includes("Cpu")) return { emoji: "🔥", command: "/cpu 1h", chart: "/chart cpu 24h", board: "starci-host" }
        if (name.includes("Disk")) return { emoji: "🗄", command: "/disk", chart: "/chart disk 7d", board: "starci-host" }
        return { emoji: "💾", command: "/ram 1h", chart: "/chart ram 24h", board: "starci-host" }
    }
    if (/^(Pod|Deployment|Container|DockerContainer|Volume|Node)/.test(name)) return { emoji: "🧩", command: "/svc", chart: null, board: "starci-services" }
    if (/Postgres|Database/.test(name)) return { emoji: "🐘", command: "/svc", chart: null, board: "starci-app" }
    if (name.includes("Redis")) return { emoji: "🧱", command: "/svc", chart: null, board: "starci-app" }
    if (/Probe|Certificate/.test(name)) return { emoji: "📡", command: "/status", chart: null, board: "starci-deployments" }
    if (/ErrorRate|Slow/.test(name)) return { emoji: "🌐", command: logs, chart: "/chart 5xx 24h", board: "starci-app" }
    return app ? { emoji: "🚨", command: logs, chart: null, board: "starci-app" } : { emoji: "🚨", command: "/alerts", chart: null, board: "starci-deployments" }
}

/** Whether an app bot may silence an alert: only its own (a stack of its scope); a host alert reaches every app, so no app silences it. */
export const silenceable = (scope: Scope, labels: Readonly<Record<string, string>>): boolean => {
    const stack = labels.stack ?? ""
    return stack !== "" && scope.stacks.includes(stack)
}

const secondsBetween = (from: string, to: number): number => (to - Date.parse(from)) / 1000

/** An environment as a person says it. */
const ENVS: Readonly<Record<string, string>> = { production: "bản thật", prod: "bản thật", staging: "bản thử", dev: "bản dev" }

/** Where an alert is: the app and its environment (of its stack), else the machine, and the part of it. */
export const whereOf = (scope: Scope & { readonly envs?: readonly { readonly env: string; readonly stack: string }[] }, labels: Readonly<Record<string, string>>): string => {
    const stack = labels.stack ?? ""
    const env = scope.envs?.find((one) => one.stack === stack)?.env
    const place = env !== undefined ? `${scope.project}, ${ENVS[env] ?? env}` : stack !== "" ? stack : ""
    const part = labels.service ?? labels.deployment ?? labels.pod ?? labels.instance ?? ""
    return [place, part].filter((one) => one !== "").join(" · ")
}

/** The Grafana board of an alert, narrowed to its stack, or null without a Grafana door. */
const boardLink = (grafana: string | null, labels: Readonly<Record<string, string>>): string | null => {
    if (grafana === null) return null
    const stack = labels.stack ?? ""
    return `${grafana.replace(/\/$/, "")}/d/${alertTopic(labels).board}${stack === "" ? "" : `?var-stack=${encodeURIComponent(stack)}`}`
}

const clock = (at: string, offsetMinutes: number): string => {
    const ms = Date.parse(at)
    return Number.isFinite(ms) ? new Date(ms + offsetMinutes * 60_000).toISOString().slice(11, 16) : "?"
}

/**
 * The message of one notification, in Vietnamese: each firing alert with its severity, what is wrong (the rule's title and summary), where,
 * since when and for how long, its threshold and rule name, and the likely cause when one is given (`cause`, the app's top mover); each
 * resolved one with how long it lasted. The buttons under the first firing alert lead to the related command and to the chart, and for an
 * app alert silence it for 1 hour (`offer` registers the offer and returns its button data).
 */
export const alertMessage = (payload: WebhookPayload, scope: Scope, nowMs: number, offer: (alert: WebhookAlert) => string, cause?: string, view: { readonly grafana: string | null; readonly offsetMinutes: number } = { grafana: null, offsetMinutes: 420 }): { readonly html: string; readonly keyboard: Keyboard } => {
    const firing = payload.alerts.filter((alert) => alert.status === "firing")
    const resolved = payload.alerts.filter((alert) => alert.status === "resolved")
    const lines: string[] = []
    const titleOf = (alert: WebhookAlert): string => escapeHtml(alert.annotations.title ?? alert.labels.alertname ?? "Cảnh báo")
    for (const alert of firing.slice(0, 8)) {
        const critical = alert.labels.severity === "critical"
        const where = whereOf(scope, alert.labels)
        lines.push(`${critical ? "🔴" : "⚠️"}${alertTopic(alert.labels).emoji} <b>${critical ? "Nghiêm trọng" : "Cảnh báo"}: ${titleOf(alert)}</b>`)
        if (where !== "") lines.push(escapeHtml(where))
        const since = `Đã kéo dài ${formatDuration(secondsBetween(alert.startsAt, nowMs))}, từ ${clock(alert.startsAt, view.offsetMinutes)}.`
        lines.push([alert.annotations.summary === undefined ? "" : escapeHtml(alert.annotations.summary), since].filter((part) => part !== "").join(" "))
        const facts = [alert.annotations.threshold === undefined ? "" : `ngưỡng: ${escapeHtml(alert.annotations.threshold)}`, escapeHtml(alert.labels.alertname ?? "")].filter((part) => part !== "")
        lines.push(`<i>${facts.join(" · ")}</i>`)
    }
    if (firing.length > 8) lines.push(`<i>… và ${String(firing.length - 8)} cảnh báo nữa (/alerts)</i>`)
    if (cause !== undefined && firing.length > 0) lines.push(`🔎 Có thể do: ${escapeHtml(cause)}`)
    for (const alert of resolved.slice(0, 8)) {
        const where = whereOf(scope, alert.labels)
        const ended = Date.parse(alert.endsAt)
        lines.push(`✅ <b>Đã hết: ${titleOf(alert)}</b>${where === "" ? "" : ` · ${escapeHtml(where)}`} sau ${formatDuration(((Number.isFinite(ended) ? ended : nowMs) - Date.parse(alert.startsAt)) / 1000)}`)
    }
    if (resolved.length > 8) lines.push(`<i>… và ${String(resolved.length - 8)} cảnh báo đã hết nữa</i>`)
    const first = firing[0]
    const keyboard: Button[][] = []
    if (first !== undefined) {
        const topic = alertTopic(first.labels)
        const link = boardLink(view.grafana, first.labels)
        const chart: Button[] = link !== null ? [{ text: "Xem biểu đồ", url: link }] : topic.chart === null ? [] : [{ text: "Xem biểu đồ", data: `c:${topic.chart}` }]
        keyboard.push([...chart, { text: "Xem chi tiết", data: `c:${topic.command}` }])
        const own = firing.find((alert) => silenceable(scope, alert.labels))
        if (own !== undefined) keyboard.push([{ text: "🔕 Tắt báo 1 giờ", data: offer(own) }])
    }
    return { html: fitMessage(lines.join("\n")), keyboard }
}

/** The query of the likely cause of a host alert, within the app's own services (never another app's): CPU or memory top mover. */
export const causeKind = (payload: WebhookPayload): "cpu" | "memory" | null => {
    const names = payload.alerts.filter((alert) => alert.status === "firing").map((alert) => alert.labels.alertname ?? "")
    if (names.some((name) => /Cpu/i.test(name))) return "cpu"
    if (names.some((name) => /Memory/i.test(name))) return "memory"
    return null
}
