import { writeFileSync } from "node:fs"
import { resolve } from "node:path"
import { UsageError } from "../../shared/errors.js"
import { EVERYONE, defineVerb } from "../../shared/verb.js"
import { STACK_LOCK, withLock } from "../../shared/state/locks.js"
import { lanesRoot } from "../../shared/config/lanes.js"
import { laneHolder, waitSeconds } from "../../shared/lane/holder.js"
import { runArgv } from "../../shared/lane/run-argv.js"

/** The locks a person holds by hand. The locks of an install and of a gate are taken by the commands that do them. */
const LOCKS: readonly string[] = [STACK_LOCK]

/** `starci lane lock stack -- <command>`: holds a lock of the host exactly as long as one command runs, so that a session that died can keep nothing. */
export const laneLockVerb = defineVerb({
    path: ["lane", "lock"],
    summary: "hold a named lock of this host while one command runs (stack: the one shared dev stack): it is let go when the command ends, fails or dies; while another process holds it this waits, and says who does with the id starci lane kill takes",
    effect: "local-write",
    roles: EVERYONE,
    schema: "starci/lane-lock",
    flags: {
        name: { kind: "string", summary: `the lock: ${LOCKS.join(", ")}`, required: true, positional: true },
        command: { kind: "rest", summary: "the command and its arguments, after -- (a heavy one among them also books its memory in the pool)", required: true },
        lane: { kind: "string", summary: "the lane that holds it (default: STARCI_LANE, else the branch lane/<lane>)" },
        wait: { kind: "string", summary: "seconds to wait for the lock before LOCK_BUSY (default: until it is free)" },
        out: { kind: "string", summary: "also write the command's whole output to this file" },
        dir: { kind: "string", summary: "the lanes folder, where the run is recorded for starci lane reap (default: STARCI_LANES_DIR, else lanes.root of .config/lanes.yaml, else <harness state>/lanes)" },
    },
    run: async (context, flags) => {
        if (!LOCKS.includes(flags.name)) throw new UsageError(`no lock "${flags.name}" to hold by hand: ${LOCKS.join(", ")}`)
        const lane = await laneHolder(context.cwd, flags.lane)
        const words = flags.command.join(" ")
        const { run, waitedSeconds } = await withLock(lanesRoot(flags.dir), flags.name, { lane, command: words.slice(0, 300), waitSeconds: waitSeconds(flags.wait), say: context.progress }, async (held) => {
            context.progress(`lock ${held.id} held by ${lane} (pid ${String(process.pid)})`)
            return { run: await runArgv(flags.command, context.cwd, `lane lock ${flags.name}: ${words.slice(0, 80)}`, held.spawned), waitedSeconds: held.waitedSeconds }
        })
        if (flags.out !== undefined) writeFileSync(resolve(context.cwd, flags.out), `${run.stdout}\n${run.stderr}`)
        for (const text of [run.stdout, run.stderr]) if (text !== "") context.progress(text)
        return {
            data: { lock: flags.name, lane, waitedSeconds, exitCode: run.exitCode, timedOut: run.timedOut, stdout: run.stdout.slice(-4000), stderr: run.stderr.slice(-4000) },
            message: `${words} exited ${String(run.exitCode)} under the lock ${flags.name} (let go)`,
            exitCode: run.exitCode === 0 ? 0 : 1,
        }
    },
})
