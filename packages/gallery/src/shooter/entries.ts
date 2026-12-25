// Declarative gallery shooter configuration, fixtures, screen state entries, screen discovery, and GraphQL empty-state helper.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { join, relative } from "node:path"
import { SCREEN_SCHEMA } from "../screen.ts"

export const SHOOT_CONFIG_SCHEMA = "starci/gallery-shoot-config" as const

export interface ShootConfig {
    readonly schema: typeof SHOOT_CONFIG_SCHEMA
    readonly base: string
    readonly workspaceId?: string
    readonly grantKey?: string
    readonly refreshCookie?: string
    readonly keepOperations?: readonly string[]
    readonly playwrightVersion?: string
    readonly locale?: string
    readonly guest?: boolean
}

export interface ShootAction {
    readonly click?: string
    readonly eval?: string
    readonly type?: string
    readonly into?: string
    readonly press?: string
    readonly optional?: boolean
    readonly timeout?: number
    readonly settle?: number
}

export interface RestMock {
    readonly match: string
    readonly status?: number
    readonly contentType?: string
    readonly headers?: Readonly<Record<string, string>>
    readonly json?: unknown
    readonly file?: string
}

export type GraphqlPatchTuple = readonly [string, unknown]

export interface ScreenStateFields {
    readonly path?: string
    readonly params?: Readonly<Record<string, string>>
    readonly member?: string
    readonly guest?: boolean
    readonly waitFor?: string
    readonly actions?: readonly ShootAction[]
    readonly mock?: Readonly<Record<string, unknown>>
    readonly patch?: Readonly<Record<string, readonly GraphqlPatchTuple[]>>
    readonly rest?: readonly RestMock[]
    readonly keep?: readonly string[]
    readonly state?: string
    readonly now?: string
    readonly freshTab?: boolean
}

export interface ScreenStateEntry extends ScreenStateFields {
    readonly at?: Readonly<Record<string, ScreenStateFields>>
}

export interface DiscoveredScreen {
    readonly id: string
    readonly area: string
    readonly screen: string
    readonly dir: string
    readonly route?: string
    readonly app?: string
    /** Its screen.yaml is of another schema number than 2: nothing else of it is read, and it is not shot. */
    readonly outdated?: boolean
    /** Whether it has a screen.yaml, which records the place of every region: only then is a breach of contexts/ui/structure/fold/ a problem, else it is a note. */
    readonly placed?: boolean
    /** Why the page is a working surface, or a form (contexts/media/screen-record/places.yaml's two exemptions, screen.yaml). */
    readonly workspace?: string
    readonly form?: string
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)

const asString = (value: unknown): string | undefined => (typeof value === "string" ? value : undefined)

const asBoolean = (value: unknown): boolean | undefined => (typeof value === "boolean" ? value : undefined)

const asNumber = (value: unknown): number | undefined => (typeof value === "number" && Number.isFinite(value) ? value : undefined)

const asStringRecord = (value: unknown): Readonly<Record<string, string>> | undefined => {
    if (!isRecord(value)) return undefined
    const out: Record<string, string> = {}
    for (const [key, item] of Object.entries(value)) {
        if (typeof item === "string") out[key] = item
    }
    return out
}

const asStringArray = (value: unknown): readonly string[] | undefined => {
    if (!Array.isArray(value)) return undefined
    return value.filter((item): item is string => typeof item === "string")
}

const parseJsonFile = (filePath: string): unknown => {
    const raw = readFileSync(filePath, "utf8")
    try {
        return JSON.parse(raw) as unknown
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        throw new Error(`invalid JSON in ${filePath}: ${message}`, { cause: error })
    }
}

/** Reads and validates `gallery/shoot.json` from `repoRoot`. Returns null if the file does not exist. */
export function loadShootConfig(repoRoot: string): ShootConfig | null {
    const filePath = join(repoRoot, "gallery", "shoot.json")
    if (!existsSync(filePath)) return null
    const parsed = parseJsonFile(filePath)
    if (!isRecord(parsed)) throw new Error(`${filePath} must be a JSON object`)
    if (parsed.schema !== SHOOT_CONFIG_SCHEMA) {
        throw new Error(`${filePath} must declare "schema": "${SHOOT_CONFIG_SCHEMA}"`)
    }
    const base = asString(parsed.base)?.trim()
    if (base === undefined || base === "") {
        throw new Error(`${filePath} must declare a non-empty string "base"`)
    }
    const workspaceId = asString(parsed.workspaceId)
    const grantKey = asString(parsed.grantKey)
    const refreshCookie = asString(parsed.refreshCookie)
    const keepOperations = asStringArray(parsed.keepOperations)
    const playwrightVersion = asString(parsed.playwrightVersion)
    const locale = asString(parsed.locale)
    const guest = asBoolean(parsed.guest)
    return {
        schema: SHOOT_CONFIG_SCHEMA,
        base: base.replace(/\/$/u, ""),
        ...(workspaceId !== undefined ? { workspaceId } : {}),
        ...(grantKey !== undefined ? { grantKey } : {}),
        ...(refreshCookie !== undefined ? { refreshCookie } : {}),
        ...(keepOperations !== undefined ? { keepOperations } : {}),
        ...(playwrightVersion !== undefined ? { playwrightVersion } : {}),
        ...(locale !== undefined ? { locale } : {}),
        ...(guest !== undefined ? { guest } : {}),
    }
}

/** Reads one raw fixture JSON from `gallery/data/fixtures/<name>.json`, or `gallery/fixtures/` of a gallery that still has screens. */
export function fixtureOf(repoRoot: string, name: string): unknown {
    const moved = join(repoRoot, "gallery", "data", "fixtures", `${name}.json`)
    const filePath = existsSync(moved) ? moved : join(repoRoot, "gallery", "fixtures", `${name}.json`)
    if (!existsSync(filePath)) throw new Error(`fixture ${name} has no file ${filePath}`)
    return parseJsonFile(filePath)
}

/** Recursively replaces every `{ "$fixture": "<name>" }` object with the expanded contents of `gallery/fixtures/<name>.json`. */
export function expandFixtures(repoRoot: string, value: unknown, seen: ReadonlySet<string> = new Set()): unknown {
    if (Array.isArray(value)) return value.map((item) => expandFixtures(repoRoot, item, seen))
    if (!isRecord(value)) return value
    if (typeof value.$fixture === "string") {
        const name = value.$fixture
        if (seen.has(name)) throw new Error(`cyclic $fixture reference: ${name}`)
        const nextSeen = new Set(seen)
        nextSeen.add(name)
        return expandFixtures(repoRoot, fixtureOf(repoRoot, name), nextSeen)
    }
    const out: Record<string, unknown> = {}
    for (const [key, inner] of Object.entries(value)) {
        out[key] = expandFixtures(repoRoot, inner, seen)
    }
    return out
}

const parseAction = (value: unknown): ShootAction | null => {
    if (!isRecord(value)) return null
    const click = asString(value.click)
    const evalScript = asString(value.eval)
    const type = asString(value.type)
    const into = asString(value.into)
    const press = asString(value.press)
    const optional = asBoolean(value.optional)
    const timeout = asNumber(value.timeout)
    const settle = asNumber(value.settle)
    return {
        ...(click !== undefined ? { click } : {}),
        ...(evalScript !== undefined ? { eval: evalScript } : {}),
        ...(type !== undefined ? { type } : {}),
        ...(into !== undefined ? { into } : {}),
        ...(press !== undefined ? { press } : {}),
        ...(optional !== undefined ? { optional } : {}),
        ...(timeout !== undefined ? { timeout } : {}),
        ...(settle !== undefined ? { settle } : {}),
    }
}

const parseRestMock = (value: unknown): RestMock | null => {
    if (!isRecord(value)) return null
    const match = asString(value.match)
    if (match === undefined) return null
    const status = asNumber(value.status)
    const contentType = asString(value.contentType)
    const headers = asStringRecord(value.headers)
    const file = asString(value.file)
    return {
        match,
        ...(status !== undefined ? { status } : {}),
        ...(contentType !== undefined ? { contentType } : {}),
        ...(headers !== undefined ? { headers } : {}),
        ...(file !== undefined ? { file } : {}),
        ...("json" in value ? { json: value.json } : {}),
    }
}

const parsePatches = (value: unknown): Readonly<Record<string, readonly GraphqlPatchTuple[]>> | undefined => {
    if (!isRecord(value)) return undefined
    const out: Record<string, GraphqlPatchTuple[]> = {}
    for (const [op, list] of Object.entries(value)) {
        if (!Array.isArray(list)) continue
        const tuples: GraphqlPatchTuple[] = []
        for (const item of list) {
            if (Array.isArray(item) && item.length >= 2 && typeof item[0] === "string") {
                tuples.push([item[0], item[1]])
            }
        }
        out[op] = tuples
    }
    return out
}

const parseStateFields = (value: unknown): ScreenStateFields => {
    if (!isRecord(value)) return {}
    const path = asString(value.path)
    const params = asStringRecord(value.params)
    const member = asString(value.member)
    const guest = asBoolean(value.guest)
    const waitFor = asString(value.waitFor)
    const actions = Array.isArray(value.actions) ? value.actions.map(parseAction).filter((item): item is ShootAction => item !== null) : undefined
    const mock = isRecord(value.mock) ? value.mock : undefined
    const patch = parsePatches(value.patch)
    const rest = Array.isArray(value.rest) ? value.rest.map(parseRestMock).filter((item): item is RestMock => item !== null) : undefined
    const keep = asStringArray(value.keep)
    const state = asString(value.state)
    const now = asString(value.now)
    const freshTab = asBoolean(value.freshTab)
    return {
        ...(path !== undefined ? { path } : {}),
        ...(params !== undefined ? { params } : {}),
        ...(member !== undefined ? { member } : {}),
        ...(guest !== undefined ? { guest } : {}),
        ...(waitFor !== undefined ? { waitFor } : {}),
        ...(actions !== undefined ? { actions } : {}),
        ...(mock !== undefined ? { mock } : {}),
        ...(patch !== undefined ? { patch } : {}),
        ...(rest !== undefined ? { rest } : {}),
        ...(keep !== undefined ? { keep } : {}),
        ...(state !== undefined ? { state } : {}),
        ...(now !== undefined ? { now } : {}),
        ...(freshTab !== undefined ? { freshTab } : {}),
    }
}

/** Reads one screen state value, its per-width overrides included; what is not well formed is dropped. */
export const parseScreenEntry = (value: unknown): ScreenStateEntry => {
    const base = parseStateFields(value)
    if (!isRecord(value) || !isRecord(value.at)) return base
    const at: Record<string, ScreenStateFields> = {}
    for (const [widthKey, override] of Object.entries(value.at)) {
        at[widthKey] = parseStateFields(override)
    }
    return { ...base, at }
}

/** Reads `gallery/screens/<id>.state.json` with recursive `$fixture` expansion; returns `{}` when absent. */
export function entryOf(repoRoot: string, id: string): ScreenStateEntry {
    const filePath = join(repoRoot, "gallery", "screens", `${id}.state.json`)
    if (!existsSync(filePath)) return {}
    const expanded = expandFixtures(repoRoot, parseJsonFile(filePath))
    return parseScreenEntry(expanded)
}

/** Reads the sample `gallery/data/<name>.json` a shape names; throws when there is none. */
export function dataOf(repoRoot: string, name: string): ScreenStateEntry {
    const filePath = join(repoRoot, "gallery", "data", ...name.split("/")) + ".json"
    if (!existsSync(filePath)) throw new Error(`the sample ${name} has no file ${filePath}`)
    return parseScreenEntry(expandFixtures(repoRoot, parseJsonFile(filePath)))
}

/** Lists all screen ids (`<area>/<screen>`) that have a `.state.json` file under `gallery/screens/`, sorted. */
export function entryIds(repoRoot: string): readonly string[] {
    const screensDir = join(repoRoot, "gallery", "screens")
    if (!existsSync(screensDir)) return []
    const ids: string[] = []
    const walk = (dir: string): void => {
        for (const name of readdirSync(dir)) {
            const full = join(dir, name)
            if (statSync(full).isDirectory()) walk(full)
            else if (name.endsWith(".state.json")) {
                ids.push(relative(screensDir, full).replaceAll("\\", "/").replace(/\.state\.json$/u, ""))
            }
        }
    }
    walk(screensDir)
    return ids.sort()
}

/** Merges per-width `at[String(width)]` overrides into the base screen state entry. */
export function entryAt(entry: ScreenStateEntry, width: number): ScreenStateFields {
    const override = entry.at?.[String(width)]
    if (override === undefined) return entry
    return { ...entry, ...override }
}

const readYamlScalar = (text: string, key: string): string | undefined => {
    const pattern = new RegExp(`^${key}:\\s*(.+?)\\s*(?:#.*)?$`, "mu")
    const raw = pattern.exec(text)?.[1]?.trim()
    if (raw === undefined || raw === "") return undefined
    return raw.replace(/^["']|["']$/gu, "")
}

/** Extracts `route` and optional `app` from a screen folder's `screen.yaml` or `explain.md` front matter. */
export function screenMetaOf(dir: string): { readonly found: boolean } & Pick<DiscoveredScreen, "route" | "app" | "outdated" | "placed" | "workspace" | "form"> {
    const yamlPath = join(dir, "screen.yaml")
    if (existsSync(yamlPath)) {
        const text = readFileSync(yamlPath, "utf8")
        if (readYamlScalar(text, "schema") !== String(SCREEN_SCHEMA)) return { found: true, outdated: true }
        const route = readYamlScalar(text, "route")
        const app = readYamlScalar(text, "app")
        if (route !== undefined) {
            const workspace = readYamlScalar(text, "workspace")
            const form = readYamlScalar(text, "form")
            return {
                found: true,
                route,
                ...(app !== undefined ? { app } : {}),
                placed: true,
                ...(workspace !== undefined ? { workspace } : {}),
                ...(form !== undefined ? { form } : {}),
            }
        }
    }
    const explainPath = join(dir, "explain.md")
    if (!existsSync(explainPath)) return { found: false }
    const text = readFileSync(explainPath, "utf8")
    const front = /^---\r?\n([\s\S]*?)\r?\n---/u.exec(text)?.[1] ?? ""
    const route = readYamlScalar(front, "route")
    const app = readYamlScalar(front, "app")
    return {
        found: true,
        ...(route !== undefined ? { route } : {}),
        ...(app !== undefined ? { app } : {}),
    }
}

/** Discovers every screen under `gallery/pages/<area>/<screen>/` that has a `screen.yaml` or `explain.md`. */
export function discoverScreens(repoRoot: string): readonly DiscoveredScreen[] {
    const pagesDir = join(repoRoot, "gallery", "pages")
    if (!existsSync(pagesDir)) return []
    const found: DiscoveredScreen[] = []
    for (const area of readdirSync(pagesDir).sort()) {
        const areaDir = join(pagesDir, area)
        if (!statSync(areaDir).isDirectory()) continue
        for (const screen of readdirSync(areaDir).sort()) {
            const dir = join(areaDir, screen)
            if (!statSync(dir).isDirectory()) continue
            const { found: isScreen, ...meta } = screenMetaOf(dir)
            if (!isScreen) continue
            found.push({ id: `${area}/${screen}`, area, screen, dir, ...meta })
        }
    }
    return found
}

/** Derives the target state for a screen: `entry.state`, else `-error` / `-loading` suffix of screen name, else `"loaded"`. */
export function stateOf(screen: Pick<DiscoveredScreen, "screen">, entry: Pick<ScreenStateFields, "state">): string {
    const suffix = /-(error|loading)$/u.exec(screen.screen)?.[1]
    return entry.state ?? suffix ?? "loaded"
}

/**
 * Resolves the concrete URL path for a screen by substituting `[param]` and `:param` placeholders from
 * `{ workspaceId }` defaults and `entry.params`. Throws if any route parameter remains unresolved.
 */
export function pathOf(
    screen: Pick<DiscoveredScreen, "id" | "route">,
    entry: Pick<ScreenStateFields, "path" | "params">,
    workspaceId?: string,
): string {
    const template = entry.path ?? screen.route
    if (template === undefined || template === "") {
        throw new Error(`screen ${screen.id} declares no route`)
    }
    const params: Record<string, string> = {
        ...(workspaceId !== undefined ? { workspaceId } : {}),
        ...(entry.params ?? {}),
    }
    const replacedBrackets = template.replace(/\[([A-Za-z0-9_]+)\]/gu, (full, name: string) => params[name] ?? full)
    const replaced = replacedBrackets.replace(/(^|\/):([A-Za-z_][A-Za-z0-9_]*)(?=\/|$|\?|#)/gu, (full, slash: string, name: string) => {
        const value = params[name]
        return value === undefined ? full : `${slash}${value}`
    })
    if (/\[[A-Za-z0-9_]+\]/u.test(replaced) || /(^|\/):[A-Za-z_][A-Za-z0-9_]*(?=\/|$|\?|#)/u.test(replaced)) {
        throw new Error(`route ${replaced} has an unresolved parameter that gallery/screens/${screen.id}.state.json params must provide`)
    }
    return replaced
}

/**
 * Transforms a real GraphQL JSON payload into an empty-state payload: lists of records become `[]`,
 * lists of count entries keep their keys with counts zeroed, and `total` / `count` / `*Count` / `*count` numeric fields become `0`.
 */
export function emptied(value: unknown): unknown {
    if (Array.isArray(value)) {
        if (value.some((entry) => isRecord(entry) && "count" in entry)) {
            return value.map((entry) => emptied(entry))
        }
        return value.some((entry) => isRecord(entry)) ? [] : value
    }
    if (!isRecord(value)) return value
    const out: Record<string, unknown> = {}
    for (const [key, inner] of Object.entries(value)) {
        if (typeof inner === "number" && /(^total$|count$|^count$|Count$)/u.test(key)) {
            out[key] = 0
        } else {
            out[key] = emptied(inner)
        }
    }
    return out
}
