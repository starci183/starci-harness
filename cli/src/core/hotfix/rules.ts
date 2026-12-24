import { readFileSync } from "node:fs"
import { join } from "node:path"
import { parse } from "yaml"
import { z } from "zod"
import { Refusal } from "../../shared/errors.js"
import { locateContexts } from "../config/policy.js"

export const HOTFIX_SCHEMA = "starci/hotfix"

const hotfixSchema = z.strictObject({
    schema: z.literal(HOTFIX_SCHEMA),
    maxFiles: z.number().int().positive(),
    maxLines: z.number().int().positive(),
    healthWaitSeconds: z.number().int().positive(),
})

/** The limits of a hotfix (contexts/authority/hotfix.yaml). */
export type HotfixRules = z.infer<typeof hotfixSchema>

/** Loads and validates contexts/authority/hotfix.yaml from `dir`. */
export const loadHotfixRules = (dir: string = join(locateContexts(), "authority")): HotfixRules => {
    const file = join(dir, "hotfix.yaml")
    let raw: unknown
    try {
        raw = parse(readFileSync(file, "utf8"))
    } catch (error: unknown) {
        throw new Refusal("INFRA_INVALID", `${file} is not readable yaml: ${error instanceof Error ? error.message : String(error)}`)
    }
    const parsed = hotfixSchema.safeParse(raw)
    if (!parsed.success) throw new Refusal("INFRA_INVALID", `${file} is invalid: ${z.prettifyError(parsed.error)}`)
    return parsed.data
}
