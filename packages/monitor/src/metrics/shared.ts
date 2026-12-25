import { define } from "./definition.ts"
import type { Counter, Histogram, LabelLists } from "./definition.ts"

const sharedCounter = <const L extends LabelLists>(name: string, help: string, labels: L): Counter<L> => define({ kind: "counter", name, help, labels }, true)

const sharedHistogram = <const L extends LabelLists>(name: string, help: string, labels: L, buckets: readonly number[]): Histogram<L> => define({ kind: "histogram", name, help, labels, buckets }, true)

const AI_OUTCOMES = ["ok", "malformed", "refused", "transient", "unavailable"] as const

/** 100 ms to 5 minutes. */
const AI_BUCKETS = [0.1, 0.25, 0.5, 1, 2.5, 5, 10, 20, 40, 60, 120, 300]

/** The lists an app gives of its AI calls. */
export interface AiLists<Provider extends string, Tier extends string, Operation extends string> {
    readonly providers: readonly Provider[]
    readonly tiers: readonly Tier[]
    readonly operations: readonly Operation[]
}

/** The metrics more than one app has: one name, one set of labels and one set of buckets, so that one board and one alert read them all. The app gives the lists only it knows. */
export const sharedMetrics = {
    /** Calls of a model: how long and how they ended, their tokens, their failures, and the keys taken out of use. */
    ai: <const Provider extends string, const Tier extends string, const Operation extends string>({ providers, tiers, operations }: AiLists<Provider, Tier, Operation>) => ({
        duration: sharedHistogram(
            "starci_ai_request_duration_seconds",
            "How long a call of a model took, by provider, tier, operation and how it ended.",
            { provider: providers, tier: tiers, operation: operations, outcome: AI_OUTCOMES },
            AI_BUCKETS,
        ),
        tokens: sharedCounter("starci_ai_tokens_total", "Tokens of the calls of a model, by provider, tier and direction.", { provider: providers, tier: tiers, direction: ["input", "output"] }),
        errors: sharedCounter("starci_ai_errors_total", "Calls of a model that gave no usable answer, by provider, tier and how they ended.", { provider: providers, tier: tiers, outcome: AI_OUTCOMES }),
        keysDropped: sharedCounter("starci_ai_provider_keys_dropped_total", "Keys of a provider taken out of use, by provider and reason.", { provider: providers, reason: ["auth", "missing", "quota"] }),
    }),
    /** Webhooks received, by the door they came through and what became of them. */
    webhooks: <const Door extends string, const Outcome extends string>({ doors, outcomes }: { readonly doors: readonly Door[]; readonly outcomes: readonly Outcome[] }) =>
        sharedCounter("starci_webhook_received_total", "Webhooks received, by door and what became of them.", { door: doors, outcome: outcomes }),
    /** Mails handed to the mail server. */
    mail: () => sharedCounter("starci_mail_sent_total", "Mails sent, by whether the mail server took them.", { outcome: ["ok", "failed"] }),
    /** What happened to payments. */
    payments: () => sharedCounter("starci_payment_events_total", "Payments, by what happened: money received, matched to an order, not matching one, failed.", { outcome: ["received", "matched", "mismatched", "failed"] }),
    /** Sign-ins by method. */
    signIns: <const Method extends string>({ methods }: { readonly methods: readonly Method[] }) =>
        sharedCounter("starci_auth_sign_ins_total", "Sign-ins, by method and whether they succeeded.", { method: methods, outcome: ["ok", "failed"] }),
    /** Sign-ups. */
    signUps: () => sharedCounter("starci_auth_sign_ups_total", "Sign-ups, by how far they came.", { outcome: ["started", "confirmed", "refused"] }),
    /** Requests refused by a rate limit. */
    rateLimited: <const Tier extends string>({ tiers }: { readonly tiers: readonly Tier[] }) =>
        sharedCounter("starci_http_rate_limited_total", "Requests refused for coming too often, by the tier of the limit.", { tier: tiers }),
} as const
