#!/usr/bin/env node
// CLI entry for `@starci/gallery/shooter-cli`.
import { pathToFileURL } from "node:url"
import { DEFAULT_WIDTHS, runGalleryShooter } from "./capture.ts"
import { runDraftShooter } from "./draft.ts"

export const SHOOTER_CLI_HELP = `usage: starci test shoot [-- node <this program> [<area>/<screen> | <area> ...] [--screens <id,id>] [--local-web http://localhost:3560] [--member owner] [--base <origin>] [--widths 1440,390] [--scale 1] [--json <file>] [--help]]
       starci test shoot -- node <this program> --shapes [--skeletons] [<kind>s | <kind>s/<Name> | <kind>s/<Name>/<shape> ...] [the same flags]
       starci test shoot -- node <this program> --draft <module.tsx> --out <folder> [--widths 1440,390] [--scale 1] [--json <file>]
  <this program> is node_modules/@starci/gallery/dist/shooter/cli.js of the app or of its gallery/. Reads gallery/shoot.json, gallery/fixtures/<name>.json, and gallery/screens/<area>/<screen>.state.json; shoots gallery/pages/<area>/<screen>/ at 1440 and 390.
  --shapes reads gallery/shapes/<kind>s/<Name>/shape.yaml and shoots every shape (contexts/media/shape/shots.yaml); --skeletons shoots the skeletons in their place, to check them: the gallery never shows one.
  --draft mounts a TSX module (default export: one React element or component without props for each shape id, Grammar only) in a browser with the app's front end and writes <folder>/<shape>.<width>.png; no web server of the app and no gallery/shoot.json are read.`

export interface ParsedShooterArgs {
    readonly help: boolean
    readonly filters: readonly string[]
    readonly shapes?: boolean
    readonly skeletons?: boolean
    readonly member?: string
    readonly base?: string
    readonly widths?: readonly number[]
    readonly scale?: number
    readonly localWeb?: string
    readonly jsonOut?: string
    /** A draft module to draw in place of running pages; always together with `out`. */
    readonly draft?: string
    /** The folder the pictures of a draft go to. */
    readonly out?: string
}

const VALUE_FLAGS = new Set(["--member", "--base", "--widths", "--scale", "--json", "--local-web", "--screens", "--draft", "--out"])

/** What names another target or another origin, so it cannot go with a draft. */
const NOT_WITH_DRAFT = ["--shapes", "--skeletons", "--screens", "--member", "--base", "--local-web"] as const

/** Parses CLI arguments for the declarative gallery shooter. */
export function parseShooterArgs(argv: readonly string[]): ParsedShooterArgs {
    if (argv.includes("--help") || argv.includes("-h")) {
        return { help: true, filters: [] }
    }
    const filters: string[] = []
    let member: string | undefined
    let base: string | undefined
    let widths: number[] | undefined
    let scale: number | undefined
    let localWeb: string | undefined
    let jsonOut: string | undefined
    let shapes = false
    let skeletons = false
    let draft: string | undefined
    let out: string | undefined

    for (let i = 0; i < argv.length; i += 1) {
        const token = argv[i]
        if (token === undefined) continue
        if (VALUE_FLAGS.has(token)) {
            const value = argv[i + 1]
            if (value === undefined) {
                throw new Error(`flag ${token} requires a value`)
            }
            i += 1
            if (token === "--member") member = value
            else if (token === "--base") base = value
            else if (token === "--widths") {
                widths = value
                    .split(",")
                    .map((part) => part.trim())
                    .filter((part) => part !== "")
                    .map(Number)
            } else if (token === "--scale") {
                scale = Number(value)
                if (!Number.isFinite(scale) || scale <= 0) {
                    throw new Error(`--scale must be a positive number (got "${value}")`)
                }
            } else if (token === "--local-web") localWeb = value
            else if (token === "--json") jsonOut = value
            else if (token === "--draft") draft = value
            else if (token === "--out") out = value
            else if (token === "--screens") {
                for (const part of value.split(",")) {
                    const trimmed = part.trim()
                    if (trimmed !== "") filters.push(trimmed)
                }
            }
            continue
        }
        if (token === "--skeletons") {
            skeletons = true
            continue
        }
        if (token === "--shapes") {
            shapes = true
            continue
        }
        if (token.startsWith("--")) {
            throw new Error(`unknown flag ${token}`)
        }
        filters.push(token)
    }

    if (draft === undefined && out !== undefined) throw new Error("--out goes with --draft: the pictures of a running page stand beside its record")
    if (draft !== undefined) {
        if (out === undefined) throw new Error("--draft needs --out <folder>: the pictures of a draft never stand beside a record")
        const other = NOT_WITH_DRAFT.find((flag) => argv.includes(flag)) ?? filters[0]
        if (other !== undefined) throw new Error(`--draft draws the module alone: leave out ${other}`)
    }

    return {
        help: false,
        filters,
        ...(shapes ? { shapes } : {}),
        ...(skeletons ? { skeletons } : {}),
        ...(member !== undefined ? { member } : {}),
        ...(base !== undefined ? { base } : {}),
        ...(widths !== undefined ? { widths } : {}),
        ...(scale !== undefined ? { scale } : {}),
        ...(localWeb !== undefined ? { localWeb } : {}),
        ...(jsonOut !== undefined ? { jsonOut } : {}),
        ...(draft !== undefined ? { draft } : {}),
        ...(out !== undefined ? { out } : {}),
    }
}

/** A draft run passes only without a problem, pictures or not: unlike a run over running pages, nothing of it is tolerated. */
export const draftExitCode = (report: { readonly problems: readonly string[] }): number => (report.problems.length > 0 ? 1 : 0)

/** Runs the gallery shooter CLI with `argv` against `repoRoot` (defaults to `process.cwd()`). Returns process exit code. */
export async function runShooterCli(argv: readonly string[], repoRoot: string = process.cwd()): Promise<number> {
    const parsed = parseShooterArgs(argv)
    if (parsed.help) {
        process.stdout.write(`${SHOOTER_CLI_HELP}\n`)
        return 0
    }
    if (parsed.draft !== undefined && parsed.out !== undefined) {
        const drawn = await runDraftShooter({
            repoRoot,
            draft: parsed.draft,
            out: parsed.out,
            widths: parsed.widths ?? DEFAULT_WIDTHS,
            ...(parsed.scale !== undefined ? { scale: parsed.scale } : {}),
            ...(parsed.jsonOut !== undefined ? { jsonOut: parsed.jsonOut } : {}),
        })
        return draftExitCode(drawn)
    }
    const report = await runGalleryShooter({
        repoRoot,
        filters: parsed.filters,
        ...(parsed.shapes === true ? { shapes: true } : {}),
        ...(parsed.skeletons === true ? { skeletons: true } : {}),
        widths: parsed.widths ?? DEFAULT_WIDTHS,
        ...(parsed.member !== undefined ? { member: parsed.member } : {}),
        ...(parsed.base !== undefined ? { base: parsed.base } : {}),
        ...(parsed.scale !== undefined ? { scale: parsed.scale } : {}),
        ...(parsed.localWeb !== undefined ? { localWeb: parsed.localWeb } : {}),
        ...(parsed.jsonOut !== undefined ? { jsonOut: parsed.jsonOut } : {}),
    })
    return report.breached > 0 || (report.problems.length > 0 && report.results.length === 0) ? 1 : 0
}

const isMainModule = (): boolean => {
    const entry = process.argv[1]
    if (entry === undefined || entry === "") return false
    return import.meta.url === pathToFileURL(entry).href
}

if (isMainModule()) {
    runShooterCli(process.argv.slice(2))
        .then((code) => {
            process.exitCode = code
        })
        .catch((error: unknown) => {
            const message = error instanceof Error ? error.message : String(error)
            process.stderr.write(`starci test shoot: ${message}\n`)
            process.exitCode = 1
        })
}
