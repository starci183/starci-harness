import { readFileSync } from "node:fs"
import { installRefusals } from "../../shared/packages/install-guard.js"
import type { InstallRefusal } from "../../shared/packages/install-guard.js"
import { Refusal } from "../../shared/errors.js"
import { defineVerb, EVERYONE } from "../../shared/verb.js"

interface GuardData {
    readonly command: string
    readonly cwd: string
    readonly refusals: readonly InstallRefusal[]
    readonly verdict: "allow" | "deny"
}

const asRecord = (value: unknown): Record<string, unknown> => (typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {})

const asText = (value: unknown): string => (typeof value === "string" ? value : "")

/** What a host's pre-tool hook hands over on stdin: `{ tool_input: { command } | { file_path, ... }, cwd }` (Claude Code, Codex and Devin alike). */
const hookInput = (fallbackCwd: string): { command: string; cwd: string } => {
    const raw = readFileSync(0, "utf8")
    let parsed: unknown
    try {
        parsed = JSON.parse(raw)
    } catch {
        throw new Refusal("HOST_GUARD_INPUT", "the hook input on stdin is no JSON object with tool_input.command or tool_input.file_path")
    }
    const record = asRecord(parsed)
    const input = asRecord(record.tool_input)
    return { command: asText(input.command), cwd: asText(record.cwd) || fallbackCwd }
}

/**
 * `starci host guard <command...>`: judges a shell command line before it runs (contexts/machine/computer.md):
 * every npm, pnpm or yarn command of it that writes a node_modules, chained, backgrounded or wrapped, is refused when its target's
 * node_modules is a junction or symlink, or a real folder another worktree links to. With `--hook` it reads a host's pre-tool hook input
 * on stdin and answers with the host's deny decision, so every agent host runs the same guard. A hook input
 * that edits a file instead of running a command is never denied.
 */
export const hostGuardVerb = defineVerb({
    path: ["host", "guard"],
    summary: "judge a shell command line before it runs: an npm, pnpm or yarn command that writes node_modules (ci, install, i, uninstall, update, prune, dedupe, rebuild, link and their aliases), chained, in the background or wrapped (&&, ;, |, &, start /b, cmd /c, sh -c), is refused when its target node_modules is a junction or symlink or another worktree's node_modules links to it; --hook reads a pre-tool hook's JSON on stdin and prints the deny decision, and never denies a file edit",
    effect: "read",
    judges: true,
    roles: EVERYONE,
    schema: "starci/host-guard",
    flags: {
        line: { kind: "rest", summary: "the command line to judge (with --hook: read from stdin)" },
        hook: { kind: "boolean", summary: "read the host's pre-tool hook input ({ tool_input: { command } or { file_path }, cwd }) on stdin and print its answer: a deny decision, or an empty answer" },
    },
    run: (context, flags) => {
        const { command, cwd } = flags.hook ? hookInput(context.cwd) : { command: flags.line.join(" "), cwd: context.cwd }
        const refusals = command.trim() === "" ? [] : installRefusals(command, cwd)
        const data: GuardData = { command, cwd, refusals, verdict: refusals.length === 0 ? "allow" : "deny" }
        const reason = refusals.map((refusal) => `${refusal.command}: ${refusal.message}`).join("\n")
        if (flags.hook) {
            const decision = refusals.length === 0 ? {} : { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: `starci host guard (contexts/machine/server.md): ${reason}` } }
            return Promise.resolve({ data, message: JSON.stringify(decision) })
        }
        return Promise.resolve({ data, message: refusals.length === 0 ? "allow: no command writes node_modules through a link" : `deny\n${reason}`, ...(refusals.length === 0 ? {} : { exitCode: 1 }) })
    },
})
