import { existsSync, readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { parse } from "yaml"
import { z } from "zod"
import { Refusal } from "../../shared/errors.js"
// A list of names may be written as one name: `contract new --check result-json:keys=summary` gives a string, not a list.
// A comma in that one name is a list written as text (`a,b`), which would silently become one name: write [a, b] or a|b.
const namesSchema = z.union([
    z.string().min(1).refine((name) => !name.includes(","), { message: "a list of names is written as [a, b] (or a|b in contract new), not \"a,b\"" }).transform((name) => [name]),
    z.array(z.string()),
])

/** The value types an output key may declare; `string[]` is an array of strings. */
export const outputTypeSchema = z.enum(["string", "number", "boolean", "object", "array", "string[]"])

/** The type of one output key. */
export type OutputType = z.infer<typeof outputTypeSchema>

/** Primitive checks supported by the master-plan presets. */
export const primitiveCheckSchema = z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("starci"), args: z.array(z.string()).min(1) }),
    // `verdict` names a key of the filed result that must agree with the exit code the harness observed (0: passed, else
    // failed), so a suite report is judged by the run itself and the worker's verdict can only make it red. `coverage: changed`
    // narrows a jest run's coverage to the changed logic files under allowPaths (core/testing/coverage-scope.ts), so the app's own
    // thresholds judge what the task changed and the whole measured scope stays CI's.
    z.object({
        kind: z.literal("command"),
        run: z.union([z.string().min(1), z.array(z.string()).min(1)]),
        verdict: z.string().regex(/^[A-Za-z]\w*$/).optional(),
        coverage: z.literal("changed").optional(),
    }),
    z.object({ kind: z.literal("files"), onlyAllowPaths: z.boolean().optional(), mustExist: namesSchema.optional() }),
    // `expect` pins values a key must hold, so a report that names its own failure can never pass by carrying the key.
    z.object({
        kind: z.literal("json"),
        file: z.string().min(1),
        requiredKeys: namesSchema,
        types: z.record(z.string(), outputTypeSchema).optional(),
        expect: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional(),
    }),
    z.object({ kind: z.literal("probe"), url: z.url(), status: z.coerce.number().int() }),

])

/** One primitive check after preset expansion. */
export type PrimitiveCheck = z.infer<typeof primitiveCheckSchema>

/**
 * Who observed what a check judges. T0: the harness itself (a process it ran on the clean checkout, a probe, CI, the tree).
 * T1: values parsed from files whose digests a T0 receipt holds; no check kind reads one, and a ledger row may still carry it.
 * T2: the worker's own claims (its filed result, a json file it wrote). Only T0 and T1 prove behaviour; a T2 check may make a
 * task red, never green by itself.
 */
export type TrustTier = "T0" | "T1" | "T2"

/** The trust tier of a check, by its kind alone, so no preset or contract can declare a claim to be an observation. */
export const trustTier = (kind: string): TrustTier => {
    return kind === "json" ? "T2" : "T0"
}

/** The kinds a check written out in a contract proves behaviour with: each runs, or reads, what the harness observed. */
export const keyNameSchema = z.string().regex(/^[A-Za-z]\w*$/, "a key is letters, digits and '_', starting with a letter")

const presetSchema = z.object({
    summary: z.string(),
    behavioural: z.boolean(),
    args: z.array(z.string()).optional(),
    check: z.record(z.string(), z.unknown()),
})

const presetsFileSchema = z.object({ schema: z.literal("starci/check-presets"), presets: z.record(z.string(), presetSchema) })
export type CheckPreset = z.infer<typeof presetSchema>
/**
 * The folders of the tree this CLI stands in that hold `name`: beside the CLI (the copy a published package carries), else beside cli/
 * in a checkout. `declared`, when set, is tried first.
 */
const locate = (name: string, marker: string, declared: string | undefined, refusal: string): string => {
    const packageRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..")
    const candidates = [declared, join(packageRoot, name), join(packageRoot, "..", name)].filter((path): path is string => path !== undefined && path !== "")
    const found = candidates.find((path) => existsSync(join(path, marker)))
    if (found === undefined) throw new Refusal(refusal, `no ${name}/ folder with ${marker} (looked in ${candidates.join(", ")})`)
    return found
}

/** The infra/ folder (roles.yaml, catalog/, host/, vps/): STARCI_INFRA_DIR, else the one of this CLI's tree. */
export const locateInfra = (): string => locate("infra", "roles.yaml", process.env.STARCI_INFRA_DIR, "INFRA_NOT_FOUND")

/** The ops/ folder (checks.yaml, uat.yaml, hotfix.yaml) of this CLI's tree. */
export const locateOps = (): string => locate("ops", "checks.yaml", undefined, "OPS_NOT_FOUND")

/** A tracked example of this CLI's tree, `.config.example/<name>`: the shipped default of a setting .config/ may override. */
export const exampleFile = (name: string): string => join(locate(".config.example", name, undefined, "OPS_NOT_FOUND"), name)

const invalid = (file: string, message: string): Refusal => new Refusal("OPS_INVALID", `${file} is invalid: ${message}`)

const readYaml = <T>(file: string, schema: z.ZodType<T>): T => {
    const parsed = schema.safeParse(parse(readFileSync(file, "utf8")))
    if (!parsed.success) throw invalid(file, z.prettifyError(parsed.error))
    return parsed.data
}
export const loadOps = (dir: string = locateOps()): { readonly dir: string; readonly root: string; readonly presets: Record<string, CheckPreset> } => {
    const presets = readYaml(join(dir, "checks.yaml"), presetsFileSchema).presets
    // A preset may call itself behavioural only when its check is observed by the harness (T0 or T1).
    const claimed = Object.entries(presets).filter(([, preset]) => preset.behavioural && trustTier(String(preset.check.kind)) === "T2")
    if (claimed.length > 0) throw invalid(join(dir, "checks.yaml"), `${claimed.map(([name]) => name).join(", ")} read what the worker claims (T2), so none can be behavioural`)
    return { dir, root: dirname(dir), presets }
}
