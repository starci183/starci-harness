import { z } from "zod"
import { Refusal } from "../../shared/errors.js"
import { runtimeConfig } from "../config/runtime-config.js"
import type { HistoryLimits } from "../../shared/state/history.js"

const count = z.number().int().positive()
const schema = z.strictObject({ hostEvents: count, slotEvents: count, memoryProfiles: count, runs: count })

/** Private overrides are validated before opening the machine database. */
export const retentionLimits = (): HistoryLimits => {
    const result = schema.safeParse(runtimeConfig("retention.yaml"))
    if (!result.success) throw new Refusal("INFRA_INVALID", ".config/retention.yaml: " + z.prettifyError(result.error))
    return result.data
}
