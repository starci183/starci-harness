// Pictures of a draft: a TSX module outside the app's tree, mounted in a real browser with the front end of the app (contexts/app/brand.md).
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import type TypeScript from "typescript"
import type { ViteDevServer } from "vite"
import type { PlaywrightBrowser, PlaywrightPage } from "./playwright-types.ts"
import { findFrontEnd, oneLine, openPage, packageFolder, rootImport, serve, tsAliases, waitStill } from "./render.ts"
import type { FrontEnd } from "./render.ts"
import { SHOT_HEIGHTS, fitViewportToScrollers, loadPlaywright, sha256File } from "./viewport.ts"

const SHAPE_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u
const EXPECTED = "expected `export default { \"<shape id>\": <element or component without props>, ... }`"

/** The lines of `file` that hand-make markup: an intrinsic JSX tag, `style=` or `className=`. */
export function handMarkup(ts: typeof TypeScript, file: string): readonly string[] {
    const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
    const found: string[] = []
    const report = (node: TypeScript.Node, what: string): void => {
        found.push(`${file}:${String(source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1)}: ${what}`)
    }
    const visit = (node: TypeScript.Node): void => {
        if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
            const tag = node.tagName.getText(source)
            if (/^[a-z]/u.test(tag.slice(tag.lastIndexOf(".") + 1))) report(node, `<${tag}> is hand markup: use the Grammar component that draws it (Text, Stack, Grid, Card, Button, ...)`)
        }
        if (ts.isJsxAttribute(node)) {
            const name = node.name.getText(source)
            if (name === "style" || name === "className") report(node, `${name}= is a hand-made look: use the props of the Grammar component`)
        }
        ts.forEachChild(node, visit)
    }
    visit(source)
    return found
}

const entrySource = (draft: string, front: FrontEnd): string => `import * as React from "react"
import { createRoot } from "react-dom/client"
${rootImport(front)}
import * as mod from ${JSON.stringify(draft)}
const draft = mod.default
const isShape = (value) => React.isValidElement(value) || typeof value === "function" || typeof value?.$$typeof === "symbol"
const state = (window.__draft = { keys: null, bad: [], errors: [] })
if (draft !== null && typeof draft === "object" && !Array.isArray(draft) && !React.isValidElement(draft)) {
    state.keys = Object.keys(draft)
    state.bad = state.keys.filter((key) => !isShape(draft[key]))
}
const id = new URLSearchParams(location.search).get("shape")
if (id !== null && state.keys?.includes(id)) {
    const value = draft[id]
    const failed = (error) => state.errors.push(String(error?.message ?? error))
    createRoot(document.getElementById("root"), { onUncaughtError: failed, onCaughtError: failed }).render(
        React.createElement(Root, null, React.isValidElement(value) ? value : React.createElement(value)),
    )
}
state.ready = true
`

interface DraftState {
    readonly ready?: boolean
    readonly keys: readonly string[] | null
    readonly bad: readonly string[]
    readonly errors: readonly string[]
}

const stateOfPage = (page: PlaywrightPage): Promise<DraftState | null> => page.evaluate(() => (window as unknown as { __draft?: DraftState }).__draft ?? null)

/** The shape ids the module exports, or a refusal of one line. */
export function shapesOf(state: DraftState | null, draft: string, errors: readonly string[]): readonly string[] {
    if (state === null) throw new Error(`${draft} did not load: ${[...new Set(errors)].join("; ")}`)
    if (state.keys === null || state.keys.length === 0) throw new Error(`${draft} has no shapes in its default export: ${EXPECTED}`)
    const unnamed = state.keys.find((key) => !SHAPE_ID.test(key))
    if (unnamed !== undefined) throw new Error(`${draft}: "${unnamed}" is not a shape id (kebab-case): ${EXPECTED}`)
    if (state.bad.length > 0) throw new Error(`${draft}: ${state.bad.join(", ")} is no element and no component: ${EXPECTED}`)
    return state.keys
}

/** Whether a shape is seen on its page: `#root` has a height, or an element of the page is seen: a drawer or a dialog hangs over the page and gives
 * `#root` none. What only a screen reader gets is one pixel large, so it is not. It runs in the page: it may use nothing of this module. */
export const isSomethingDrawn = (): boolean =>
    (document.getElementById("root")?.getBoundingClientRect().height ?? 0) > 0 ||
    [...document.body.querySelectorAll("*")].some((one) => {
        const { width, height } = one.getBoundingClientRect()
        return width >= 8 && height >= 8 && one.checkVisibility({ visibilityProperty: true, opacityProperty: true })
    })

/** One picture of a shape at a width. */
export interface DraftShot {
    readonly id: string
    readonly width: number
    readonly sha256: string
    readonly notes: readonly string[]
}

/** What a draft run is told. */
export interface RunDraftOptions {
    readonly repoRoot: string
    readonly draft: string
    readonly out: string
    readonly widths: readonly number[]
    readonly scale?: number
    readonly jsonOut?: string
    readonly stdout?: (line: string) => void
    readonly stderr?: (line: string) => void
}

/** What a draft run made. */
export interface DraftReport {
    readonly results: readonly DraftShot[]
    readonly problems: readonly string[]
}

const isShotWidth = (width: number): width is keyof typeof SHOT_HEIGHTS => width === 1440 || width === 390

/** Draws every shape of a draft module at each width into `out` as `<shape>.<width>.png`; a console error or a failed render is a problem. */
export async function runDraftShooter(options: RunDraftOptions): Promise<DraftReport> {
    const repoRoot = resolve(options.repoRoot)
    const draft = resolve(repoRoot, options.draft)
    const out = resolve(repoRoot, options.out)
    const widths = options.widths.filter(isShotWidth)
    if (widths.length === 0 || widths.length !== options.widths.length) throw new Error(`the pictures of a draft are 1440 and 390 only (got ${options.widths.join(",")})`)
    if (!existsSync(draft)) throw new Error(`no draft module at ${draft}`)
    const front = findFrontEnd(repoRoot)
    const ts = createRequire(join(packageFolder("typescript", [front.folder, repoRoot, join(repoRoot, "fe", "gallery")]), "package.json"))(".") as typeof TypeScript
    const markup = handMarkup(ts, draft)
    if (markup.length > 0) throw new Error(`a draft is Grammar only:\n${markup.join("\n")}`)

    const stdout = options.stdout ?? ((line: string) => {
        process.stdout.write(`${line}\n`)
    })
    const stderr = options.stderr ?? ((line: string) => {
        process.stderr.write(`${line}\n`)
    })
    const results: DraftShot[] = []
    const problems: string[] = []
    const work = mkdtempSync(join(tmpdir(), "starci-draft-"))
    let server: ViteDevServer | undefined
    let browser: PlaywrightBrowser | undefined
    let count: number
    try {
        const served = await serve({ repoRoot, front, work, aliases: tsAliases(ts, front.folder), entry: entrySource(draft.replaceAll("\\", "/"), front), allow: [dirname(draft)] })
        server = served.server
        const chromePath = process.env.CHROME_PATH?.trim()
        browser = await loadPlaywright(repoRoot).chromium.launch(chromePath !== undefined && chromePath !== "" ? { executablePath: chromePath } : {})

        // The first visit lets vite bundle the dependencies, and reads what the module exports.
        const first = await openPage(browser, served.url, 1440, 1)
        const shapes = shapesOf(await stateOfPage(first.page), draft, [...served.faults, ...first.errors])
        await first.close()
        count = shapes.length
        mkdirSync(out, { recursive: true })

        for (const shape of shapes) {
            for (const width of widths) {
                const label = `${shape}/${String(width)}`
                const file = join(out, `${shape}.${String(width)}.png`)
                const { page, errors, close } = await openPage(browser, `${served.url}?shape=${shape}`, width, options.scale ?? 1)
                try {
                    await page.evaluate(async () => {
                        await document.fonts.ready
                    })
                    if (!(await waitStill(page))) errors.push("the page never stood still")
                    await fitViewportToScrollers(page, width, SHOT_HEIGHTS[width])
                    await waitStill(page)
                    if (!(await page.evaluate(isSomethingDrawn))) errors.push("nothing was drawn")
                    await page.screenshot({ path: file, fullPage: true, animations: "disabled", timeout: 60000 })
                    errors.push(...((await stateOfPage(page))?.errors ?? []).map(oneLine))
                    const notes = [...new Set(errors)]
                    problems.push(...notes.map((note) => `${label}: ${note}`))
                    const digest = sha256File(file)
                    results.push({ id: shape, width, sha256: digest, notes })
                    stdout(`sha256 ${label} ${digest}`)
                } catch (error) {
                    problems.push(`${label}: ${oneLine(error instanceof Error ? error.message : String(error))}`)
                } finally {
                    await close()
                }
            }
        }
    } finally {
        try {
            await browser?.close()
        } finally {
            try {
                await server?.close()
            } finally {
                rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
            }
        }
    }

    for (const problem of problems) stderr(problem)
    if (options.jsonOut !== undefined && options.jsonOut !== "") writeFileSync(resolve(repoRoot, options.jsonOut), `${JSON.stringify(results, null, 2)}\n`)
    stdout(`shot ${String(results.length)} image(s) of ${String(count)} shape(s); ${String(problems.length)} problem(s)`)
    return { results, problems }
}
