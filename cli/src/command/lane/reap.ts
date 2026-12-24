import { Refusal } from "../../shared/errors.js"
import { EVERYONE, defineVerb } from "../../shared/verb.js"
import { liveReapProbe, reapLines, reapRuns } from "../../shared/state/runs.js"
import { loadLaneRules, lanesRoot } from "../../shared/config/lanes.js"
import { parseTempMinutes, reapTemp, tempReapLines } from "./temp-reap.js"

/**
 * `starci lane reap [--execute] [--temp]`: the orphan reaper (shared/state/runs.ts) over the runs the harness recorded in `<lanes>/_runs/`: a run whose
 * launcher is gone past `reap.graceMinutes` of .config/lanes.yaml has its process tree stopped and logged in `<lanes>/_reap.log`. A process the
 * harness did not record is never touched. With `--temp`, also reaps stale harness/test scratch entries in the OS temp folder (command/lane/temp-reap.ts).
 */
export const laneReapVerb = defineVerb({
    path: ["lane", "reap"],
    summary: "stop the harness-started runs (lane locks, lane gates, installs, gallery shoots and looks, app checks; recorded in <lanes>/_runs/ with their launchers) whose launcher has been gone longer than reap.graceMinutes of .config/lanes.yaml: the run's whole process tree goes and each stop is logged in <lanes>/_reap.log; a process the harness did not record is never touched (dry run until --execute; an --execute also stamps when an orphan was first seen; --temp also reaps stale scratch entries in the OS temp folder)",
    effect: "local-write",
    roles: EVERYONE,
    schema: "starci/lane-reap",
    flags: {
        dir: { kind: "string", summary: "the lanes folder (default: STARCI_LANES_DIR, else lanes.root of .config/lanes.yaml, else <harness state>/lanes)" },
        execute: { kind: "boolean", summary: "stop the orphans past their grace (default: a dry run that says what it would stop)" },
        temp: { kind: "boolean", summary: "also reap stale harness/test scratch entries in the OS temp folder older than --temp-minutes (links/junctions unlinked first, never traversed)" },
        "temp-minutes": { kind: "string", summary: "minimum age in minutes for --temp (default 60)" },
        "temp-dir": { kind: "string", summary: "override the temp directory for --temp (default: os.tmpdir())" },
    },
    run: async (_context, flags) => {
        const tempMinutes = flags.temp || flags["temp-minutes"] !== undefined ? parseTempMinutes(flags["temp-minutes"]) : undefined
        const rules = loadLaneRules()
        const root = lanesRoot(flags.dir, rules)
        const probe = await liveReapProbe()
        if (typeof probe === "string") throw new Refusal("LANE_REAP_UNREADABLE", `the process table could not be read (${probe}): nothing was judged`)
        const grace = rules.reap?.graceMinutes ?? 10
        const report = reapRuns(root, probe, grace, flags.execute)
        const tempReport = flags.temp
            ? reapTemp({
                  tempDir: flags["temp-dir"],
                  ageMinutes: tempMinutes,
                  lanesRoot: root,
                  execute: flags.execute,
              })
            : undefined
        const lines = [
            `lanes folder ${root}; grace ${String(grace)} min`,
            ...reapLines(report, flags.execute),
            ...(tempReport === undefined ? [] : tempReapLines(tempReport, flags.execute)),
        ]
        return {
            data: {
                root,
                graceMinutes: grace,
                execute: flags.execute,
                verdicts: report.verdicts.map((verdict) => ({ pid: verdict.record.pid, label: verdict.record.label, cwd: verdict.record.cwd, state: verdict.state, due: verdict.due, evidence: verdict.evidence })),
                stopped: report.stopped.map((record) => record.pid),
                ...(tempReport === undefined ? {} : { temp: tempReport }),
            },
            message: lines.join("\n"),
        }
    },
})
