import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { installRefusals } from "../../shared/packages/install-guard.js"
import type { InstallRefusal } from "../../shared/packages/install-guard.js"
import { Refusal } from "../../shared/errors.js"
import { runtimeRoot } from "../../shared/state/ledger.js"
import { sayTruths, truthsOfEdit } from "../../shared/truth-paths.js"
import { defineVerb, EVERYONE } from "../../shared/verb.js"

interface GuardData {
    readonly command: string
    readonly cwd: string
    readonly refusals: readonly InstallRefusal[]
    readonly verdict: "allow" | "deny"
    /** The names of the flows and truths that hold for an edited file, the closest first; empty for a shell command. */
    readonly truths: readonly string[]
}

const asRecord = (value: unknown): Record<string, unknown> => (typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {})

const asText = (value: unknown): string => (typeof value === "string" ? value : "")

/** The text an edit tool writes and replaces: a whole file (`content`), one replacement or a list of them. */
const editedText = (input: Record<string, unknown>): string =>
    [input, ...(Array.isArray(input.edits) ? input.edits : []).map(asRecord)].flatMap((one) => [asText(one.content), asText(one.old_string), asText(one.new_string)]).join("\n")

/** What a host's pre-tool hook hands over on stdin: `{ tool_input: { command } | { file_path, ... }, cwd }` (Claude Code, Codex and Devin alike). */
const hookInput = (fallbackCwd: string): { command: string; cwd: string; file: string; text: string } => {
    const raw = readFileSync(0, "utf8")
    let parsed: unknown
    try {
        parsed = JSON.parse(raw)
    } catch {
        throw new Refusal("HOST_GUARD_INPUT", "the hook input on stdin is no JSON object with tool_input.command or tool_input.file_path")
    }
    const record = asRecord(parsed)
    const input = asRecord(record.tool_input)
    return { command: asText(input.command), cwd: asText(record.cwd) || fallbackCwd, file: asText(input.file_path), text: editedText(input) }
}

/**
 * `starci host guard <command...>`: judges a shell command line before it runs (contexts/machine/computer/linked-install.yaml):
 * every npm, pnpm or yarn command of it that writes a node_modules, chained, backgrounded or wrapped, is refused when its target's
 * node_modules is a junction or symlink, or a real folder another worktree links to. With `--hook` it reads a host's pre-tool hook input
 * on stdin and answers with the host's deny decision, so every agent host runs the same guard. A hook input
 * that edits a file instead of running a command is never denied: the answer names the flows and the truths that hold for the file, each with its line (shared/truth-paths.ts).
 */
export const hostGuardVerb = defineVerb({
    path: ["host", "guard"],
    summary: "judge a shell command line before it runs: an npm, pnpm or yarn command that writes node_modules (ci, install, i, uninstall, update, prune, dedupe, rebuild, link and their aliases), chained, in the background or wrapped (&&, ;, |, &, start /b, cmd /c, sh -c), is refused when its target node_modules is a junction or symlink or another worktree's node_modules links to it; --hook reads a pre-tool hook's JSON on stdin and prints the deny decision, and for a file edit names the flows and the truths of contexts/ that hold for that file",
    effect: "read",
    judges: true,
    roles: EVERYONE,
    schema: "starci/host-guard",
    flags: {
        line: { kind: "rest", summary: "the command line to judge (with --hook: read from stdin)" },
        hook: { kind: "boolean", summary: "read the host's pre-tool hook input ({ tool_input: { command } or { file_path }, cwd }) on stdin and print its answer: a deny decision, or the flows and truths that hold for an edited file" },
    },
    run: (context, flags) => {
        const { command, cwd, file, text } = flags.hook ? hookInput(context.cwd) : { command: flags.line.join(" "), cwd: context.cwd, file: "", text: "" }
        const edit = file === "" ? undefined : truthsOfEdit(resolve(cwd, file), text, runtimeRoot())
        const refusals = command.trim() === "" ? [] : installRefusals(command, cwd)
        const data: GuardData = { command, cwd, refusals, verdict: refusals.length === 0 ? "allow" : "deny", truths: edit?.holdings.map((one) => one.name) ?? [] }
        const reason = refusals.map((refusal) => `${refusal.command}: ${refusal.message}`).join("\n")
        if (flags.hook) {
            const said = edit === undefined ? undefined : sayTruths(edit)
            const named = said === undefined ? {} : { hookSpecificOutput: { hookEventName: "PreToolUse", additionalContext: said } }
            const decision = refusals.length === 0 ? named : { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: `starci host guard (contexts/machine/host-stack/what.yaml): ${reason}` } }
            return Promise.resolve({ data, message: JSON.stringify(decision) })
        }
        return Promise.resolve({ data, message: refusals.length === 0 ? "allow: no command writes node_modules through a link" : `deny\n${reason}`, ...(refusals.length === 0 ? {} : { exitCode: 1 }) })
    },
})
