import { existsSync } from "node:fs"
import { WRITERS, defineVerb } from "../../shared/verb.js"
import { retentionLimits } from "../resources/retention.js"
import { trimHistory } from "../../shared/state/history.js"
import { connect, corePath, inTransaction, openCore } from "../../shared/state/ledger.js"

/** Apply insertion limits to the one machine store. Do not acquire a writer lock for a preview. */
export const slotPruneVerb = defineVerb({
    path: ["slot", "prune"],
    summary: "preview core.sqlite history limits or apply them and remove only excess events and memory profiles",
    effect: "local-write",
    roles: WRITERS,
    schema: "starci/slot-prune",
    flags: {
        execute: { kind: "boolean", summary: "apply limits from .config/retention.yaml and prune oldest history" },
    },
    run: (_context, flags) => {
        const limits = retentionLimits()
        const store = corePath()
        const execute = flags.execute
        if (!execute && !existsSync(store)) return Promise.resolve({ data: { store, execute, limits, rows: [] }, message: "no core database yet" })
        const db = execute ? openCore(store) : connect(store, true)
        try {
            const rows = execute ? inTransaction(db, () => trimHistory(db, limits, true)) : trimHistory(db, limits, false)
            const message = [store, ...rows.map(row => [
                row.table, String(row.before), "limit", String(row.limit), execute ? "removed" : "would remove", String(row.excess),
            ].join(" "))].join("\n")
            return Promise.resolve({ data: { store, execute, limits, rows }, message })
        } finally {
            db.close()
        }
    },
})
