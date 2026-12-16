// Reusable low-level Playwright helpers for gallery capture scripts (shared by declarative shooter and custom app scripts).
import { spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { join } from "node:path"
import type { PlaywrightModule, PlaywrightPage } from "./playwright-types.ts"

export const SHOT_HEIGHTS = { 1440: 900, 390: 844 } as const
export const DEFAULT_PLAYWRIGHT_VERSION = "1.62.1"
export const DEFAULT_MAX_HEIGHT = 6000

const isPlaywrightModule = (value: unknown): value is PlaywrightModule => {
    if (typeof value !== "object" || value === null || !("chromium" in value)) return false
    const chromium: unknown = value.chromium
    if (typeof chromium !== "object" || chromium === null || !("launch" in chromium)) return false
    return typeof chromium.launch === "function"
}

const assertPlaywrightModule = (value: unknown, source: string): PlaywrightModule => {
    if (!isPlaywrightModule(value)) {
        throw new Error(`module loaded from ${source} does not export chromium.launch`)
    }
    return value
}

/**
 * Loads `playwright-core` without declaring any browser dependency in app `package.json`:
 * 1. If `process.env.PLAYWRIGHT_MODULE` is set, loads that module directly.
 * 2. Otherwise loads or installs `playwright-core@<version>` into `<repoRoot>/.tools/gallery-shooter` once.
 */
export function loadPlaywright(repoRoot: string, version: string = DEFAULT_PLAYWRIGHT_VERSION): PlaywrightModule {
    const override = process.env.PLAYWRIGHT_MODULE?.trim()
    if (override !== undefined && override !== "") {
        const req = createRequire(join(repoRoot, "package.json"))
        const loaded: unknown = req(override)
        return assertPlaywrightModule(loaded, override)
    }
    const tools = join(repoRoot, ".tools", "gallery-shooter")
    const req = createRequire(join(tools, "package.json"))
    try {
        const loaded: unknown = req("playwright-core")
        return assertPlaywrightModule(loaded, tools)
    } catch {
        mkdirSync(tools, { recursive: true })
        writeFileSync(join(tools, "package.json"), JSON.stringify({ name: "gallery-shooter-tools", private: true }))
        process.stderr.write(`installing playwright-core@${version} into .tools/gallery-shooter (once)\n`)
        const run = spawnSync("npm", ["install", "--no-audit", "--no-fund", `playwright-core@${version}`], {
            cwd: tools,
            stdio: "inherit",
            shell: true,
        })
        if (run.status !== 0) {
            throw new Error(`npm install of playwright-core@${version} failed`)
        }
        const loaded: unknown = req("playwright-core")
        return assertPlaywrightModule(loaded, tools)
    }
}

/**
 * Multi-pass inner-scroller viewport height expansion: grows the viewport to fit the tallest inner scroller
 * (Grammar fixed-viewport shells and stacked mobile panes), bounded by `maxHeight`.
 */
export async function fitViewportToScrollers(
    page: PlaywrightPage,
    width: number,
    baseHeight: number,
    maxHeight: number = DEFAULT_MAX_HEIGHT,
): Promise<number> {
    let current = baseHeight
    for (let pass = 0; pass < 3; pass += 1) {
        const measured = await page.evaluate((fallback: number): number => {
            let tallest = document.documentElement.scrollHeight
            for (const element of Array.from(document.querySelectorAll("*"))) {
                const style = getComputedStyle(element)
                if (!/(auto|scroll)/u.test(style.overflowY) || element.scrollHeight <= element.clientHeight + 4) continue
                tallest = Math.max(tallest, window.innerHeight - element.clientHeight + element.scrollHeight)
            }
            return Math.max(tallest, fallback)
        }, current)
        const next = Math.min(Math.ceil(measured), maxHeight)
        if (next <= current) break
        current = next
        await page.setViewportSize({ width, height: current })
        await page.waitForTimeout(100)
    }
    return current
}

/** Hides Next.js dev overlays (`nextjs-portal`) so dev indicators never pollute gallery screenshots. */
export async function hideDevOverlays(page: PlaywrightPage): Promise<void> {
    await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" })
}

/**
 * Scrolls down the document in `0.8 * innerHeight` steps to wake intersection-observed sections and lazy media,
 * returns to `(0, 0)`, and waits (bounded) for all `document.images` to finish decoding.
 */
export async function scrollWakeLazyMedia(page: PlaywrightPage): Promise<void> {
    await page.evaluate(async (): Promise<void> => {
        for (let y = 0; y < document.documentElement.scrollHeight; y += Math.max(200, Math.floor(window.innerHeight * 0.8))) {
            window.scrollTo(0, y)
            await new Promise<void>((done) => {
                setTimeout(done, 80)
            })
        }
        window.scrollTo(0, 0)
    })
    await page
        .waitForFunction(() => Array.from(document.images).every((image) => image.complete), undefined, { timeout: 10000 })
        .catch(() => undefined)
}

/** Returns the hex SHA-256 digest of a file on disk. */
export function sha256File(filePath: string): string {
    return createHash("sha256").update(readFileSync(filePath)).digest("hex")
}
