#!/usr/bin/env node
// CLI entry for `@starci/gallery/shooter-cli`: the pictures of a draft module.
import { pathToFileURL } from "node:url"
import { runDraftShooter } from "./draft.ts"

export const SHOOTER_CLI_HELP = `usage: starci test shoot -- node <this program> --draft <module.tsx> --out <folder> [--widths 1440,390] [--scale 1] [--json <file>] [--help]
  <this program> is node_modules/@starci/gallery/dist/shooter/cli.js of the app or of its fe/gallery/.
  --draft mounts a TSX module (default export: one React element or component without props for each shape id, Grammar only) in a browser with the app's front end and writes <folder>/<shape>.<width>.png; no web server of the app is read.`

const DEFAULT_WIDTHS = [1440, 390] as const

export interface ParsedShooterArgs {
    readonly help: boolean
    readonly widths?: readonly number[]
    readonly scale?: number
    readonly jsonOut?: string
    /** The draft module to draw; always together with `out`. */
    readonly draft?: string
    /** The folder the pictures of the draft go to. */
    readonly out?: string
}

const VALUE_FLAGS = new Set(["--widths", "--scale", "--json", "--draft", "--out"])

/** Parses CLI arguments for the draft shooter. */
export function parseShooterArgs(argv: readonly string[]): ParsedShooterArgs {
    if (argv.includes("--help") || argv.includes("-h")) {
        return { help: true }
    }
    let widths: number[] | undefined
    let scale: number | undefined
    let jsonOut: string | undefined
    let draft: string | undefined
    let out: string | undefined

    for (let i = 0; i < argv.length; i += 1) {
        const token = argv[i] ?? ""
        if (!VALUE_FLAGS.has(token)) throw new Error(token.startsWith("--") ? `unknown flag ${token}` : `unknown argument ${token}`)
        const value = argv[i + 1]
        if (value === undefined) throw new Error(`flag ${token} requires a value`)
        i += 1
        if (token === "--widths") {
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
        } else if (token === "--json") jsonOut = value
        else if (token === "--draft") draft = value
        else out = value
    }

    if (draft === undefined) throw new Error("needs --draft <module.tsx>")
    if (out === undefined) throw new Error("--draft needs --out <folder>")

    return {
        help: false,
        draft,
        out,
        ...(widths !== undefined ? { widths } : {}),
        ...(scale !== undefined ? { scale } : {}),
        ...(jsonOut !== undefined ? { jsonOut } : {}),
    }
}

/** A draft run passes only without a problem, pictures or not. */
export const draftExitCode = (report: { readonly problems: readonly string[] }): number => (report.problems.length > 0 ? 1 : 0)

/** Runs the draft shooter CLI with `argv` against `repoRoot` (defaults to `process.cwd()`). Returns process exit code. */
export async function runShooterCli(argv: readonly string[], repoRoot: string = process.cwd()): Promise<number> {
    const parsed = parseShooterArgs(argv)
    if (parsed.draft === undefined || parsed.out === undefined) {
        process.stdout.write(`${SHOOTER_CLI_HELP}\n`)
        return 0
    }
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
