import { existsSync, readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"
import { parse } from "yaml"
import { z } from "zod"

/** What the readers of contexts/ (truth-tree.ts) and of flows/ (flow-tree.ts) share: finding yaml files, and reading one by its schema. */

/** A text that says something. */
export const words = z.string().trim().min(1)
export const wordList = z.array(words).min(1)

/** One fault of a file: where, and what to write instead. */
export interface FormFault {
    readonly file: string
    readonly detail: string
}

/** What a file says and how long it is, or why it says nothing. */
export type FormRead<T> = { readonly data: T; readonly lines: number } | { readonly fault: string }

export const readText = (file: string): string => readFileSync(file, "utf8").replaceAll("\r\n", "\n")

/** Every file under `dir` whose name `accept` takes, with forward slashes; none of node_modules. */
export const filesUnder = (dir: string, accept: RegExp): string[] =>
    existsSync(dir)
        ? readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
              // an installed checkout has far more files there than of its own, so they are not even walked
              if (entry.isDirectory()) return entry.name === "node_modules" ? [] : filesUnder(join(dir, entry.name), accept)
              return entry.isFile() && accept.test(entry.name) ? [join(dir, entry.name).replaceAll("\\", "/")] : []
          })
        : []

/** Every yaml file under `dir`, by name. */
export const yamlUnder = (dir: string): string[] =>
    existsSync(dir)
        ? readdirSync(dir, { recursive: true, withFileTypes: true })
              .filter((entry) => entry.isFile() && /\.ya?ml$/.test(entry.name))
              .map((entry) => join(entry.parentPath, entry.name))
              .sort((left, right) => left.localeCompare(right, "en"))
        : []

export const issues = (error: z.ZodError): string => error.issues.map((issue) => `${issue.path.map(String).join(".") || "the file"}: ${issue.message}`).join("; ")

const firstLine = (error: unknown): string => (error instanceof Error ? (error.message.split("\n")[0] ?? "") : String(error))

/** Reads the text of one file by its form. */
export const readForm = <T>(text: string, schema: z.ZodType<T>): FormRead<T> => {
    let raw: unknown
    try {
        raw = parse(text)
    } catch (error: unknown) {
        return { fault: `is not YAML: ${firstLine(error)}` }
    }
    const parsed = schema.safeParse(raw)
    return parsed.success ? { data: parsed.data, lines: text.trimEnd().split("\n").length } : { fault: issues(parsed.error) }
}
