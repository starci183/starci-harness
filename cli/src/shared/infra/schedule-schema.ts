import { z } from "zod"

export const argvSchema = z.array(z.string().min(1)).min(1)

/** A schedule a service registers with the host's own scheduler. */
export const scheduleSchema = z.strictObject({
    kind: z.literal("schedule"),
    name: z.string().regex(/^StarCi [A-Za-z0-9][A-Za-z0-9 -]*$/, "a schedule is named StarCi <words>"),
    everyMinutes: z.number().int().min(1).max(1439).optional(),
    atLogon: z.literal(true).optional(),
    argv: argvSchema,
    env: z.record(z.string().regex(/^[A-Za-z_]\w*$/), z.string()).optional(),
    log: z.string().min(1).optional(),
})
