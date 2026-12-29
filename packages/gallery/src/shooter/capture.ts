// Declarative Playwright gallery screenshot runner (`runGalleryShooter`).
import { writeFileSync } from "node:fs"
import { join } from "node:path"
import { arrangeContext } from "./arrange.ts"
import { SCREEN_SCHEMA } from "../screen.ts"
import { discoverScreens, entryAt, entryOf, loadShootConfig, pathOf, stateOf } from "./entries.ts"
import type { DiscoveredScreen, ScreenStateEntry, ShootAction } from "./entries.ts"
import type { PlaywrightBrowser, PlaywrightPage } from "./playwright-types.ts"
import { collectFirstView, judgeFirstView } from "./first-view.ts"
import { blockBox, discoverShapes, maskLayout, overlayAlone, overlayBox, pageBox, selectorOf, shapeJobs, withMargin } from "./shapes.ts"
import type { Cut } from "./shapes.ts"
import { DEFAULT_REFRESH_COOKIE, createGuestSession, keepSession, takeSession } from "./session.ts"
import type { ActiveSession } from "./session.ts"
import { DEFAULT_PLAYWRIGHT_VERSION, SHOT_HEIGHTS, fitViewportToScrollers, hideDevOverlays, loadPlaywright, scrollWakeLazyMedia, sha256File } from "./viewport.ts"

export const DEFAULT_WIDTHS = [1440, 390] as const
const SETTLE_MS = 1200
const LOADING_HOLD_MS = 2500

export interface GalleryShotResult {
    readonly id: string
    readonly width: number
    readonly state: string
    readonly sha256: string
    readonly notes: readonly string[]
}

export interface GalleryShootReport {
    readonly results: readonly GalleryShotResult[]
    readonly problems: readonly string[]
    /** How many screens with recorded places break contexts/ui/structure/fold/ as drawn; their shots are taken all the same. */
    readonly breached: number
    readonly screenCount: number
}

export interface RunGalleryShooterOptions {
    readonly repoRoot: string
    readonly filters?: readonly string[]
    /** Shoot `gallery/shapes` in place of the screens; the filters then name kinds, things or shapes (`blocks/CheckoutOrder/paid`). */
    readonly shapes?: boolean
    /** With `shapes`: shoot the skeletons (`<shape>.loading.<width>.png`) in place of the shapes, to check them; the gallery never shows them. */
    readonly skeletons?: boolean
    readonly member?: string
    readonly base?: string
    readonly widths?: readonly number[]
    readonly scale?: number
    readonly localWeb?: string
    readonly jsonOut?: string
    readonly playwrightVersion?: string
    readonly guest?: boolean
    readonly stdout?: (line: string) => void
    readonly stderr?: (line: string) => void
}

const isShotWidth = (width: number): width is keyof typeof SHOT_HEIGHTS => width === 1440 || width === 390

const validateBase = (base: string): string => {
    const trimmed = base.trim().replace(/\/$/u, "")
    let parsed: URL
    try {
        parsed = new URL(trimmed)
    } catch {
        throw new Error(`invalid base URL "${base}": expected http:// or https:// origin`)
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        throw new Error(`refusing base URL "${base}": only http:// and https:// origins are supported`)
    }
    return trimmed
}

const runAction = async (page: PlaywrightPage, action: ShootAction, debug: boolean, stderr: (line: string) => void): Promise<void> => {
    const exec = async (): Promise<void> => {
        if (debug) stderr(`action ${JSON.stringify(action)}`)
        const timeout = action.optional === true ? 2500 : (action.timeout ?? 30000)
        if (action.click !== undefined) {
            await page.click(action.click, { timeout })
        }
        if (action.eval !== undefined) {
            const evalScript = action.eval
            const evalTimeout = action.timeout ?? 30000
            await Promise.race([
                page.evaluate(evalScript),
                new Promise<never>((_, fail) => {
                    setTimeout(() => {
                        fail(new Error(`eval timed out: ${evalScript.slice(0, 60)}`))
                    }, evalTimeout)
                }),
            ])
        }
        if (action.type !== undefined && action.into !== undefined) {
            await page.fill(action.into, action.type, { timeout: action.timeout ?? 30000 })
        }
        if (action.press !== undefined) {
            await page.keyboard.press(action.press)
        }
    }
    if (action.optional === true) {
        await exec().catch(() => undefined)
    } else {
        await exec()
    }
    await page.waitForTimeout(action.settle ?? 500)
    if (debug) stderr(`url ${page.url()}`)
}

/** Takes the picture of what the shape's own code draws: the page inside its layout, the block, the frame or the overlay; the whole window when nothing is named. Returns what is to be said of it. */
const takePicture = async (page: PlaywrightPage, opts: Pick<ShootOneOptions, "file" | "cut" | "width">, height: number): Promise<readonly string[]> => {
    const { file, cut, width } = opts
    if (cut?.kind === "layout" || cut?.kind === "overlay") {
        const selector = selectorOf(cut)
        if (cut.kind === "layout") {
            if (!(await page.evaluate(maskLayout, selector))) throw new Error(`the layout has no ${selector}`)
            await page.screenshot({ path: file, timeout: 60000 })
            return []
        }
        const box = await page.evaluate(overlayBox, selector)
        if (box === null) throw new Error("no overlay is open: its actions must open it")
        await page.screenshot({ path: file, clip: withMargin(box, width, height, 0), style: overlayAlone(selector), omitBackground: true, timeout: 60000 })
        return []
    }
    await fitViewportToScrollers(page, width, height)
    await page.waitForTimeout(400)
    if (cut === undefined || cut.kind === "page") {
        const own = cut === undefined ? null : await page.evaluate(pageBox, selectorOf(cut))
        await page.screenshot({ path: file, fullPage: true, ...(own === null ? {} : { clip: own }), timeout: 60000 })
        return cut === undefined || own !== null ? [] : [`the page has no ${selectorOf(cut)}: the whole window is shown, its layout too`]
    }
    const measure = (): ReturnType<typeof blockBox> | Promise<ReturnType<typeof blockBox>> => page.evaluate(blockBox, { component: cut.component, select: cut.select })
    let box = await measure()
    if (box === null) throw new Error(`${cut.component} is not drawn on this page: check its screen, or give \`component\` or \`select\``)
    const needed = Math.ceil(box.y + box.height) + 40
    if (needed > height) {
        await page.setViewportSize({ width, height: needed })
        await page.waitForTimeout(400)
        box = (await measure()) ?? box
    }
    await page.screenshot({ path: file, clip: withMargin(box, width, Math.max(height, needed)), timeout: 60000 })
    return []
}

interface ShootOneOptions {
    readonly browser: PlaywrightBrowser
    readonly repoRoot: string
    readonly base: string
    readonly localWeb?: string
    readonly locale: string
    readonly scale: number
    readonly grantKey?: string
    readonly keepOperations: readonly string[]
    readonly session: ActiveSession
    readonly screen: DiscoveredScreen
    readonly width: keyof typeof SHOT_HEIGHTS
    readonly path: string
    readonly state: string
    readonly baseEntry: ScreenStateEntry
    /** Where the picture goes. */
    readonly file: string
    /** What of the window is taken; the whole of it when absent. */
    readonly cut?: Cut
    readonly stderr: (line: string) => void
}

interface OneShot {
    readonly digest: string
    readonly notes: readonly string[]
    /** What the first view breaks of contexts/ui/structure/fold/, on a screen that records its places. */
    readonly breaches: readonly string[]
}

const shootOne = async (opts: ShootOneOptions): Promise<OneShot> => {
    const entry = entryAt(opts.baseEntry, opts.width)
    const height = SHOT_HEIGHTS[opts.width]
    const reducedMotion = opts.screen.area === "site" ? "reduce" : "no-preference"
    const context = await opts.browser.newContext({
        ...(opts.session.guest ? {} : { storageState: opts.session.state }),
        viewport: { width: opts.width, height },
        deviceScaleFactor: opts.scale,
        locale: opts.locale,
        colorScheme: "light",
        isMobile: opts.width < 600,
        reducedMotion,
    })
    const debug = Boolean(process.env.SHOOT_DEBUG)
    try {
        await arrangeContext(context, {
            repoRoot: opts.repoRoot,
            base: opts.base,
            state: opts.state,
            entry,
            keepOperations: opts.keepOperations,
            ...(opts.localWeb !== undefined ? { localWeb: opts.localWeb } : {}),
        })

        if (!opts.session.guest && opts.grantKey !== undefined && opts.session.grant !== undefined && entry.freshTab !== true) {
            await context.addInitScript(
                ([key, value, origin]: readonly [string, string, string]) => {
                    if (window.location.origin === origin && window.sessionStorage.getItem(key) === null) {
                        window.sessionStorage.setItem(key, value)
                    }
                },
                [opts.grantKey, opts.session.grant, opts.base] as const,
            )
        }

        const page = await context.newPage()
        const notes: string[] = []
        page.on("pageerror", (error) => {
            notes.push(`pageerror ${error.message}`)
        })
        if (debug) {
            page.on("requestfailed", (failed) => {
                opts.stderr(`failed ${failed.url().slice(0, 140)} ${failed.failure()?.errorText ?? ""}`)
            })
            page.on("response", (response) => {
                if (!response.url().includes("/_next/")) {
                    opts.stderr(`resp ${String(response.status())} ${response.url().slice(0, 140)}`)
                }
            })
            page.on("console", (message) => {
                if (message.type() === "error") {
                    opts.stderr(`console ${message.text().slice(0, 300)}`)
                }
            })
        }

        await page.goto(`${opts.base}${opts.path}`, { waitUntil: "domcontentloaded", timeout: 60000 })
        if (opts.state === "loading") {
            await page.waitForTimeout(LOADING_HOLD_MS)
        } else {
            await page.waitForLoadState("networkidle", { timeout: 20000 }).catch(() => undefined)
            if (entry.waitFor !== undefined) {
                const selector = entry.waitFor
                await page.waitForSelector(selector, { timeout: 15000 }).catch(() => {
                    notes.push(`waitFor ${selector} never appeared`)
                })
            }
            await page.waitForTimeout(SETTLE_MS)
        }

        await scrollWakeLazyMedia(page)
        await page.waitForTimeout(400)

        for (const action of entry.actions ?? []) {
            await runAction(page, action, debug, opts.stderr)
        }

        const here = new URL(page.url()).pathname
        if (!opts.session.guest && /^\/(sign-in|login|auth)/u.test(here) && !opts.path.startsWith(here)) {
            notes.push(`redirected to ${here}: the session is not accepted`)
        }

        const breaches: string[] = []
        if (opts.width === 1440 && opts.state === "loaded" && (opts.cut === undefined || opts.cut.kind === "page")) {
            const found = judgeFirstView(await page.evaluate(collectFirstView), opts.screen).map((problem) => problem.startsWith("CHIP") ? problem : `contexts/ui/structure/fold/: ${problem}`)
            ;(opts.screen.placed === true ? breaches : notes).push(...found)
        }

        await hideDevOverlays(page)
        const { file } = opts
        if (debug) opts.stderr("screenshot")
        notes.push(...(await takePicture(page, opts, height)))

        if (!opts.session.guest && opts.grantKey !== undefined && entry.freshTab !== true) {
            const nextGrant = await page
                .evaluate((key: string): string | null => window.sessionStorage.getItem(key), opts.grantKey)
                .catch(() => null)
            if (nextGrant !== null) opts.session.grant = nextGrant
        }

        return { digest: sha256File(file), notes, breaches }
    } finally {
        if (!opts.session.guest) {
            opts.session.state = await context.storageState().catch(() => opts.session.state)
        }
        await context.close()
    }
}

/** One picture family: a screen, a shape or a shape's skeleton. */
interface Job {
    readonly screen: DiscoveredScreen
    readonly entry: ScreenStateEntry
    readonly state: string
    readonly fileOf: (width: keyof typeof SHOT_HEIGHTS) => string
    readonly cut?: Cut
    readonly widths?: readonly string[]
}

const wantedScreens = (repoRoot: string, filters: readonly string[], problems: string[]): readonly Job[] =>
    discoverScreens(repoRoot)
        .filter((screen) => filters.length === 0 || filters.some((filter) => screen.id === filter || screen.area === filter))
        .filter((screen) => {
            if (screen.outdated === true) problems.push(`${screen.id}: its screen.yaml needs schema: ${String(SCREEN_SCHEMA)}`)
            return screen.outdated !== true
        })
        .map((screen) => {
            const entry = entryOf(repoRoot, screen.id)
            return { screen, entry, state: stateOf(screen, entry), fileOf: (width) => join(screen.dir, `${String(width)}.png`) }
        })

const wantedShapes = (repoRoot: string, filters: readonly string[], problems: string[], skeletons: boolean): readonly Job[] => {
    const found = discoverShapes(repoRoot)
    problems.push(...found.problems)
    return shapeJobs(repoRoot, found.docs, filters, skeletons).map((job) => ({ ...job, fileOf: (width) => job.fileOf(width === 1440 ? "1440" : "390") }))
}

/** Runs the declarative gallery shooter against the configured app origin and writes `<width>.png` beside each screen. */
export async function runGalleryShooter(options: RunGalleryShooterOptions): Promise<GalleryShootReport> {
    const config = loadShootConfig(options.repoRoot)
    const rawBase = options.base ?? config?.base
    if (rawBase === undefined || rawBase === "") {
        throw new Error(`no base URL configured: provide --base or create gallery/shoot.json with "base"`)
    }
    const base = validateBase(rawBase)
    const requestedWidths = options.widths ?? DEFAULT_WIDTHS
    const widths: (keyof typeof SHOT_HEIGHTS)[] = []
    for (const width of requestedWidths) {
        if (!isShotWidth(width)) {
            throw new Error(`gallery shots are ${DEFAULT_WIDTHS.join(" and ")} only (got ${String(width)})`)
        }
        widths.push(width)
    }

    const scale = options.scale ?? 1
    const member = options.member ?? "owner"
    const localWeb = options.localWeb ?? process.env.LOCAL_WEB_URL?.trim()
    const locale = config?.locale ?? "vi-VN"
    const grantKey = config?.grantKey
    const refreshCookie = config?.refreshCookie ?? DEFAULT_REFRESH_COOKIE
    const keepOperations = config?.keepOperations ?? []
    const workspaceId = config?.workspaceId
    const defaultGuest = options.guest ?? config?.guest ?? false
    const playwrightVersion = options.playwrightVersion ?? config?.playwrightVersion ?? DEFAULT_PLAYWRIGHT_VERSION

    const stdout = options.stdout ?? ((line: string) => {
        process.stdout.write(`${line}\n`)
    })
    const stderr = options.stderr ?? ((line: string) => {
        process.stderr.write(`${line}\n`)
    })

    const filters = options.filters ?? []
    const problems: string[] = []
    const wanted = options.shapes === true ? wantedShapes(options.repoRoot, filters, problems, options.skeletons === true) : wantedScreens(options.repoRoot, filters, problems)
    if (wanted.length === 0) {
        throw new Error(`no ${options.shapes === true ? "shape" : "screen"} matches ${filters.length > 0 ? filters.join(", ") : `(all gallery/${options.shapes === true ? "shapes" : "pages"})`}`)
    }

    const sessions = new Map<string, ActiveSession>()
    const guestSession = createGuestSession()
    const sessionFor = async (who: string, isGuest: boolean): Promise<ActiveSession> => {
        if (isGuest) return guestSession
        const existing = sessions.get(who)
        if (existing !== undefined) return existing
        const claimed = await takeSession(options.repoRoot, who, { refreshCookie, log: stderr })
        sessions.set(who, claimed)
        return claimed
    }

    const results: GalleryShotResult[] = []
    let breached = 0
    let browser: PlaywrightBrowser | undefined
    try {
        const pw = loadPlaywright(options.repoRoot, playwrightVersion)
        const chromePath = process.env.CHROME_PATH?.trim()
        browser = await pw.chromium.launch(chromePath !== undefined && chromePath !== "" ? { executablePath: chromePath } : {})

        for (const job of wanted) {
            const { screen, entry, state } = job
            if (screen.route === undefined && entry.path === undefined) {
                problems.push(`${screen.id}: its screen.yaml (or explain.md) names no route`)
                continue
            }
            const isGuest = entry.guest ?? defaultGuest
            const session = await sessionFor(entry.member ?? member, isGuest)
            let resolvedPath: string
            try {
                resolvedPath = pathOf(screen, entry, workspaceId)
            } catch (error) {
                const message = error instanceof Error ? error.message : String(error)
                problems.push(`${screen.id}: skipped, ${message}`)
                continue
            }

            for (const width of widths.filter((one) => job.widths === undefined || job.widths.includes(String(one)))) {
                const shootOpts: ShootOneOptions = {
                    browser,
                    repoRoot: options.repoRoot,
                    base,
                    ...(localWeb !== undefined && localWeb !== "" ? { localWeb } : {}),
                    locale,
                    scale,
                    ...(grantKey !== undefined ? { grantKey } : {}),
                    keepOperations,
                    session,
                    screen,
                    width,
                    path: resolvedPath,
                    state,
                    baseEntry: entry,
                    file: job.fileOf(width),
                    ...(job.cut === undefined ? {} : { cut: job.cut }),
                    stderr,
                }
                let shot: OneShot
                try {
                    shot = await shootOne(shootOpts).catch(() => shootOne(shootOpts))
                    if (shot.notes.some((note) => note.startsWith("redirected"))) {
                        shot = await shootOne(shootOpts)
                    }
                } catch (error) {
                    keepSession(session, refreshCookie)
                    const message = error instanceof Error ? error.message : String(error)
                    problems.push(`${screen.id}/${String(width)}: ${message.slice(0, 160)}`)
                    continue
                }
                if (shot.breaches.length > 0) breached += 1
                problems.push(...shot.breaches.map((breach) => `${screen.id}/${String(width)}: ${breach}`))
                keepSession(session, refreshCookie)
                results.push({ id: screen.id, width, state, sha256: shot.digest, notes: shot.notes })
                stdout(`sha256 ${screen.id}/${String(width)} ${shot.digest}${shot.notes.length > 0 ? `  ! ${shot.notes.join("; ")}` : ""}`)
            }
        }
    } finally {
        await browser?.close()
        for (const each of sessions.values()) each.unlock()
    }

    for (const problem of problems) stderr(problem)
    if (options.jsonOut !== undefined && options.jsonOut !== "") {
        writeFileSync(options.jsonOut, `${JSON.stringify(results, null, 2)}\n`)
    }
    stdout(`shot ${String(results.length)} image(s) of ${String(wanted.length)} ${options.shapes === true ? "shape(s)" : "screen(s)"}; ${String(problems.length)} problem(s)`)
    return { results, problems, breached, screenCount: wanted.length }
}
