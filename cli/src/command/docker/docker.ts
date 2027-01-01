import { run } from "../../shared/process/index.js"
import type { RunResult } from "../../shared/process/index.js"
import type { HandedOn } from "../../shared/outcome.js"
import { dockerArgv } from "./words.js"
import type { DockerWords } from "./words.js"

/** Who asks and how the output is handed on. */
export interface DockerCall extends HandedOn {
    readonly cwd: string
    readonly lane?: string | undefined
}

/** Runs the docker client with the judged words; `door` is a spec's own, so that no container of this machine is touched. */
export const dockerRun = (label: string, words: DockerWords, call: DockerCall, door: typeof run = run): Promise<RunResult> =>
    door({ kind: "appBuild", label, ...call, argv: dockerArgv(words) })
