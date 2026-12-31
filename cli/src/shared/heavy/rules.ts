import { availableParallelism, constants } from "node:os"
import { z } from "zod"
import { Refusal } from "../errors.js"
import { RUN_KINDS, SMOKE_KINDS } from "./types.js"
import type { Kind } from "./types.js"

/**
 * The rules of heavy work, one file per host: `.config/heavy.yaml` over the defaults below. This module holds their shape and their defaults, and what they
 * give a command as limits (its heap, a test run's workers, its time budget). It reads no file: the CLI hands the merged rules in (host.ts `connectHeavy`).
 */

/** The kinds whose one process has a heap cap of its own (`caps`); a test run's parent and workers have theirs in `testRun`. */
const FIXED_KINDS = ["tsc", "eslint", "build", "appBuild", "install", "uat"] as const satisfies readonly Kind[]
type FixedKind = (typeof FIXED_KINDS)[number]

const costSchema = z.strictObject({ baseMb: z.number().nonnegative(), perFileMb: z.number().nonnegative().optional(), perKlocMb: z.number().nonnegative().optional(), perLockMiB: z.number().nonnegative().optional() })

export const heavySchema = z.strictObject({
    /** The RAM all heavy work together may book, in MiB; never above what the machine (or its cgroup) has. Absent: all of it. */
    ramLimitMb: z.number().int().positive().optional(),
    /** The page file it may book beyond that; never above what the host has allocated, and none where the host reports no commit. */
    pageLimitMb: z.number().int().nonnegative(),
    /** The free commit (Windows) every start leaves the host. */
    commitFloorMb: z.number().int().nonnegative(),
    /** How long what a just-admitted command books counts against the free readings, before its own pages show in them. */
    commitRampSeconds: z.number().nonnegative(),
    /** The free disk every start leaves: it counts no commands, it keeps a full disk from breaking those that run. */
    diskFloorMb: z.number().int().nonnegative(),
    /** The free space under which `lane gate` warns and lists the landed worktrees that can be removed. */
    diskWarnMb: z.number().int().nonnegative(),
    /** The short first run of a command with no figure (smoke.ts). */
    smoke: z.strictObject({ minFreeMb: z.number().int().nonnegative(), maxSeconds: z.number().positive(), margin: z.number().min(1), kinds: z.array(z.enum(SMOKE_KINDS)) }),
    pollSeconds: z.number().positive(),
    /** How often the memory of the running commands is read. A peak that lasts under a few seconds decides nothing, and each reading is work for the host. */
    sampleSeconds: z.number().int().min(1),
    /** How long small commands pass a head that waits for room running commands will give back. */
    backfillSeconds: z.number().nonnegative(),
    /** While a head waits for memory outside the pool: how long others pass it, then how long nothing new starts, so that it can be judged and started. */
    outside: z.strictObject({ passSeconds: z.number().positive(), drainSeconds: z.number().positive() }),
    /** The margin over the average of the last `historySize` peaks. */
    safetyFactor: z.number().min(1),
    historySize: z.number().int().positive(),
    /** How a command never measured is estimated: from its measured family (figure.ts `coldJudgement`), else from the host's `jobs` or more measured jobs of its kind (`kindFigure`). */
    cold: z.strictObject({ factor: z.number().min(1), peers: z.number().int().positive(), jobs: z.number().int().positive() }),
    /** What a command that ended too soon to be sampled is recorded as. */
    shortRun: z.strictObject({ mb: z.number().int().positive(), maxMs: z.number().int().positive() }),
    /** How a server is measured and booked once it is up (server.ts). */
    server: z.strictObject({ upSeconds: z.number().positive(), measureSeconds: z.number().positive(), margin: z.number().min(1), idleMinutes: z.number().positive(), idleCpuPercent: z.number().nonnegative() }),
    /** What `app check` books for its own process at least, while it still judges inside it. */
    checkMb: z.number().int().positive(),
    caps: z.strictObject(Object.fromEntries(FIXED_KINDS.map((kind) => [kind, z.strictObject({ capMb: z.number().int().positive() })])) as Record<FixedKind, z.ZodObject<{ capMb: z.ZodNumber }, z.core.$strict>>),
    /** The weight of a program that is no node tool, by its name: it takes no heap cap, so its kind's cap says nothing about it. */
    tools: z.record(z.string(), z.number().int().positive()),
    testWorkers: z.string().regex(/^(?:\d+|\d{1,3}%)$/),
    testRun: z.strictObject({ parentMb: z.number().int().positive(), workerMb: z.number().int().positive() }),
    /** How long a kind whose caller names no budget may go without working (deadline.ts) before it is ended. */
    timeoutMinutes: z.partialRecord(z.enum(RUN_KINDS), z.number().positive()),
    timeoutMinutesPer1000Files: z.partialRecord(z.enum(RUN_KINDS), z.number().positive()),
    bootProofTimeoutSeconds: z.number().int().positive(),
    bytesPerLine: z.number().positive(),
    /** Source-size costs, for the `sourceEstimateMb` of a sample only: no booking reads them. */
    workload: z.partialRecord(z.enum(FIXED_KINDS), costSchema),
    plan: z.strictObject({
        parent: z.strictObject({ baseMb: z.number().positive(), perRecordMb: z.number().positive(), perFileMb: z.number().nonnegative(), perKlocMb: z.number().nonnegative(), minMb: z.number().int().positive(), maxMb: z.number().int().positive() }),
    }),
})

/** The rules of heavy work in force (`.config/heavy.yaml` over `heavyDefaults`), and where the disk floor is set when it is not there. */
export type HeavyRules = z.infer<typeof heavySchema> & { readonly diskFloorSource?: string | undefined }

/**
 * The defaults, for a machine of any size: the pool is the machine's own RAM, no page file is booked, and what a small machine cannot give is scaled to it
 * where it is read (`smokeFreeMb`, pool.ts `poolRoom`). A host that wants less, or its page file too, says so in its `.config/heavy.yaml`.
 */
export const heavyDefaults = {
    pageLimitMb: 0,
    commitFloorMb: 8192,
    commitRampSeconds: 60,
    diskFloorMb: 15360,
    diskWarnMb: 51200,
    smoke: { minFreeMb: 8192, maxSeconds: 180, margin: 1.5, kinds: ["tsc", "eslint", "test", "build"] },
    pollSeconds: 2,
    sampleSeconds: 5,
    backfillSeconds: 120,
    outside: { passSeconds: 600, drainSeconds: 120 },
    safetyFactor: 1.2,
    historySize: 5,
    cold: { factor: 2, peers: 3, jobs: 20 },
    shortRun: { mb: 1024, maxMs: 1000 },
    server: { upSeconds: 60, measureSeconds: 60, margin: 1.25, idleMinutes: 20, idleCpuPercent: 3 },
    checkMb: 1024,
    caps: { tsc: { capMb: 8192 }, eslint: { capMb: 8192 }, build: { capMb: 4096 }, appBuild: { capMb: 12288 }, install: { capMb: 3072 }, uat: { capMb: 4096 } },
    tools: { helm: 1024, terraform: 1024, kubeconform: 1024, shellcheck: 1024, "docker-compose-up": 4096, "docker-build": 4096 },
    testWorkers: "50%",
    testRun: { parentMb: 2048, workerMb: 1536 },
    timeoutMinutes: { install: 15, tsc: 10, eslint: 10 },
    timeoutMinutesPer1000Files: { eslint: 5 },
    bootProofTimeoutSeconds: 300,
    bytesPerLine: 52,
    workload: {
        eslint: { baseMb: 4096, perFileMb: 0.75, perKlocMb: 8 },
        tsc: { baseMb: 3072, perFileMb: 0.5, perKlocMb: 6 },
        build: { baseMb: 1536, perFileMb: 0.25, perKlocMb: 2 },
        appBuild: { baseMb: 4096, perFileMb: 0.25, perKlocMb: 5 },
        install: { baseMb: 1024, perLockMiB: 128 },
        uat: { baseMb: 4096 },
    },
    plan: {
        parent: { baseMb: 1024, perRecordMb: 3, perFileMb: 0.25, perKlocMb: 4, minMb: 2048, maxMb: 16384 },
    },
} satisfies Record<string, unknown>

/** The keys the schema does not know, as the edit that removes each: a host's own file may hold one, and the schema being strict refuses the whole file. */
const unknownKeys = (issues: z.ZodError["issues"]): string =>
    issues.flatMap((issue) => (issue.code === "unrecognized_keys" ? issue.keys.map((key) => `\ndelete \`${[...issue.path, key].map(String).join(".")}\` from the file, or mend its spelling`) : [])).join("")

/** Validates merged rules; `file` names them in the refusal. */
export const parseHeavyRules = (raw: unknown, file = ".config/heavy.yaml"): HeavyRules => {
    const parsed = heavySchema.safeParse(raw)
    if (!parsed.success) throw new Refusal("INFRA_INVALID", `${file} is invalid: ${z.prettifyError(parsed.error)}${unknownKeys(parsed.error.issues)}`)
    return parsed.data
}

/** The free memory a smoke starts at on a machine of `totalMb`: `smoke.minFreeMb`, or a quarter of a machine too small to ever have that free. */
export const smokeFreeMb = (rules: Pick<HeavyRules, "smoke">, totalMb: number): number => Math.min(rules.smoke.minFreeMb, Math.floor(totalMb / 4))

/** The heap a node tool of `kind` runs under: its cap, a process limit, never an admission rule. */
export const heapFor = (rules: Pick<HeavyRules, "caps">, kind: FixedKind): number => rules.caps[kind].capMb

/** The budget without work of a kind whose caller names none, in ms. */
export const kindTimeoutMs = (rules: Pick<HeavyRules, "timeoutMinutes">, kind: Kind): number | undefined => {
    const minutes = rules.timeoutMinutes[kind]
    return minutes === undefined ? undefined : minutes * 60_000
}

/** The most workers a test run takes: `testWorkers`, a count or a percent of the logical cores, at least one, and one core stays free for the parent. */
export const testWorkerCap = (rules: Pick<HeavyRules, "testWorkers">, cores: number = availableParallelism()): number => {
    const percent = /^(\d{1,3})%$/.exec(rules.testWorkers)?.[1]
    return Math.max(1, Math.min(cores - 1, percent === undefined ? Number(rules.testWorkers) : Math.floor((cores * Number(percent)) / 100)))
}

/** What a test run is sized to: the jest parent's cap, the workers, and the cap of each. */
export interface TestRunSizing {
    readonly parentMb: number
    readonly workers: number
    /** Each worker's heap cap and the RSS past which jest recycles it (`--workerIdleMemoryLimit`). */
    readonly workerMb: number
    /** What the run plans to take: the parent and every worker. */
    readonly holdMb: number
}

/** The size of a test run: the parent takes `testRun.parentMb`, the workers are the least of `testWorkers` and `maxWorkers`, at least one, each at `testRun.workerMb`. */
export const testRunSizing = (rules: Pick<HeavyRules, "testRun" | "testWorkers">, cores: number = availableParallelism(), maxWorkers: number = Number.MAX_SAFE_INTEGER): TestRunSizing => {
    const { parentMb, workerMb } = rules.testRun
    const workers = Math.max(1, Math.min(testWorkerCap(rules, cores), maxWorkers))
    return { parentMb, workers, workerMb, holdMb: parentMb + workers * workerMb }
}

/** The workers a machine whose pool is `capMb` can hold, at most `asked`: sized to the machine once, never to what runs on it now. */
export const machineWorkers = (rules: Pick<HeavyRules, "testRun" | "safetyFactor">, capMb: number, asked?: number): number =>
    Math.max(1, Math.min(asked ?? Infinity, Math.floor((capMb / rules.safetyFactor - rules.testRun.parentMb) / rules.testRun.workerMb)))

/** What a command nothing measured is planned at: its kind's cap, or a test run's parent and workers. */
export const plannedMb = (rules: HeavyRules, kind: Kind, cores: number = availableParallelism(), workers?: number): number =>
    kind === "test" ? testRunSizing(rules, cores, workers).holdMb : rules.caps[kind].capMb

/** `plannedMb` of a kind as a row names it: 1 for a word that is no kind (another CLI copy's). */
export const heavyWeight = (rules: HeavyRules, kind: string, cores: number = availableParallelism(), workers?: number): number =>
    (RUN_KINDS as readonly string[]).includes(kind) ? plannedMb(rules, kind as Kind, cores, workers) : 1

/** The OS priority of a heavy child. */
export const HEAVY_PRIORITY = constants.priority.PRIORITY_BELOW_NORMAL
