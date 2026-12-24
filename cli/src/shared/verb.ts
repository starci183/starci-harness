import type { RunResult } from "./heavy/index.js"
import type { CallCommand, StepFacts } from "./orchestrate/index.js"

/** The tree the command runs against: an app, the runtime itself, or no StarCi tree. */
export type TreeKind = "app" | "runtime" | "none"

/** What a verb is allowed to touch; it decides whether an agent may run it without the owner. */
export type Effect = "read" | "local-write" | "host" | "remote" | "publish"

/** Who may run a verb. */
export type Role = "owner" | "release" | "coordinator" | "lead" | "worker" | "agent" | "debug"

/**
 * One flag of a verb: its spelling, kind and help line. A `rest` flag is the verb's last operands, typed after its positional
 * (`starci test uat <script> -- <args...>`), handed over as they were; a `list` flag may be given more than once and keeps every
 * value in order (`--changed a --changed b`).
 */
export interface FlagSpec extends PositionalFlag {
    readonly kind: "boolean" | "string" | "rest" | "list"
    readonly summary: string
    readonly required?: boolean
}

/** A flag that is given as the verb's positional argument (`starci contract check <file>`) instead of `--file`. */
export interface PositionalFlag {
    readonly positional?: true
}

/** The typed values of a verb's flags, derived from its flag specs. */
export type FlagValues<F extends Readonly<Record<string, FlagSpec>>> = {
    readonly [K in keyof F]: F[K]["kind"] extends "boolean"
        ? boolean
        : F[K]["kind"] extends "rest" | "list"
          ? readonly string[]
          : F[K]["required"] extends true
          ? string
          : string | undefined
}

/** What every handler receives: where it runs, which tree it sees and the verbs of this build. */
export interface VerbContext {
    readonly cwd: string
    readonly tree: TreeKind
    readonly treeRoot: string | undefined
    readonly verbs: readonly AnyVerb[]
    /** Whether the caller asked for the one json envelope (`--json`) instead of human text. */
    readonly json: boolean
    /** Prints one progress line as it happens (a long-running verb's live log); silent under --json, whose one envelope comes at the end. */
    readonly progress: (line: string) => void
    /** Calls another command of this CLI in this process: what an orchestrator hands to `orchestrate` (shared/orchestrate). */
    readonly call: CallCommand
    /** What the orchestrator that called this command knows of it; undefined when a person typed it. A command that runs one heavy child hands it on. */
    readonly step?: StepFacts | undefined
}

/** A handler's answer: the json data, the human message, and a non-zero exit when the verb's own verdict is red (a failed lint) while its report is still printed. */
export interface VerbResult<T> {
    readonly data: T
    readonly message: string
    readonly exitCode?: number
    /** The run of a command that is one heavy command: how an orchestrator tells `measured`, `stopped` and `lost` from a failure. */
    readonly run?: { readonly id: string | null; readonly state: RunResult["state"]; readonly reason?: string | undefined } | undefined
}

/** The single definition of a verb: catalog metadata and handler in one object, so help, docs and json never drift. */
export interface VerbDefinition<T, F extends Readonly<Record<string, FlagSpec>>> {
    readonly path: readonly [string] | readonly [string, string] | readonly [string, string, string]
    readonly summary: string
    /** A verb of the harness runtime alone: an app tree never sees it. */
    readonly runtimeOnly?: true
    readonly effect: Effect
    readonly roles: readonly Role[]
    readonly schema: `starci/${string}`
    /**
     * The verb's flags. A flag named `cwd` is the CLI's own `--cwd`: a verb that declares it receives the folder as typed and
     * runs in the caller's directory; every other verb runs as if started in that folder.
     */
    readonly flags: F
    /** What the verb refuses in the values of its flags that no flag spec can say (one flag needed by the value of another), without doing anything; undefined when they are in order. */
    readonly demands?: (flags: RawFlagValues) => string | undefined
    /**
     * An @starci/hfs verb (`starci app <verb>`): the CLI hands it every argument after its path as typed (`--help` included) in
     * its one `rest` flag, and @starci/hfs owns the flags and the help; the CLI's own `--json` and `--cwd` are taken out first.
     */
    readonly forward?: true
    /**
     * An orchestrator (contexts/harness/cli/tool-or-orchestrator.yaml): it names the steps other commands do and their order, and does none itself. Without it the verb
     * is a tool. The lint rule structure/orchestrator holds the verb's own files to it.
     */
    readonly orchestrator?: true
    /** A `read` verb that judges: something red makes it exit 1. A `read` verb without it only reads, and that is no command (contexts/harness/cli/reading.yaml). */
    readonly judges?: true
    readonly run: (context: VerbContext, flags: FlagValues<F>) => Promise<VerbResult<T>>
}

/** The flag values the command line hands an erased verb. */
export type RawFlagValues = Readonly<Record<string, string | boolean | readonly string[] | undefined>>

/** Any verb, erased for the registry and the catalog: its handler takes the raw flag values main parsed. */
export interface AnyVerb extends Omit<VerbDefinition<unknown, Readonly<Record<string, FlagSpec>>>, "run"> {
    readonly run: (context: VerbContext, flags: RawFlagValues) => Promise<VerbResult<unknown>>
}

/** Declares one verb; the identity function only fixes the generic types at the definition site. */
export const defineVerb = <T, F extends Readonly<Record<string, FlagSpec>>>(
    definition: VerbDefinition<T, F>,
): VerbDefinition<T, F> => definition

/** Every role: who may run a command that reads, and one that writes locally or lands a lane. Debug lands lanes of its own like any other. */
export const EVERYONE: readonly Role[] = ["owner", "release", "coordinator", "lead", "worker", "agent", "debug"]

/** The command spelling of a verb, e.g. `check secrets`. */
export const spellingOf = (verb: AnyVerb): string => verb.path.join(" ")
