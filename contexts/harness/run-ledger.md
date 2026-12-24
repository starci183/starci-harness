# The run ledger: what a monitor reads

Every heavy command of the CLI goes through one function (`run` of `cli/src/shared/heavy/`), and every run is one row of the table `runs` in
the host store, `<runtime>/host-<8 hex>.sqlite`, written before its process exists and once more when it ends. Its log is one JSON-lines file. A reader never writes to either: it says
what runs, what waits and what a run came to from these two. The table's owner is `cli/src/shared/heavy/ledger.ts`, the log's
`cli/src/shared/heavy/log.ts`; where the store lies is [state.md](state.md). A CLI with another schema has another file beside it: a reader takes the
`host-*.sqlite` whose file or `-wal` was written last (an empty `-wal` does not count: a reader makes one), looks again at every reading, and reads no other store.

## Nothing of a run reaches a public page

HARNESS-RUN-1. A page that anyone on the internet can open never shows, sends or embeds the log text, `log_path`, `cwd`, `label`, `lane` or `reason` of a
run, nor its pids or ids. Redaction removes the credentials it knows by their shape; it does not make a folder name, a customer's name in a label or a line of
compiler output fit for strangers. A public page may show counts, kinds, states, times and MiB, of the projects its owner chose to share. The server
drops the other columns before it answers: a page that receives them and hides them has published them. Held by review.

## Columns

| column | holds |
|---|---|
| `id` | 16 hex characters; the console and a page may show the first 8 |
| `project` | the ledger id of the repository ([state.md](state.md) "How a project is found"), as in `heavy_history` and `heavy_slots` |
| `cwd`, `lane`, `label` | the folder, the lane when one is known, the words that name the command (never its arguments) |
| `kind` | `tsc`, `eslint`, `test`, `build`, `appBuild`, `install`, `uat`; of a coordinator `gate`, `land`, `batch`, `check`, `task` |
| `mode` | `real`; `smoke`, a measurement of a command without a figure; `coordinator`, a verb that calls other runs |
| `measure_only` | 1 for an explicit `--smoke`, which never passes |
| `state` | see "States" |
| `parent_id` | the run that started this one |
| `retry_of` | the run this one repeats: a retry is a new row, never a changed one |
| `pid`, `pid_start`, `boot` | the holder: the CLI process that opened the row and will write its end, when it started, and when the host booted |
| `child_pid`, `child_start` | the command itself, from its start on; null for a coordinator |
| `reserved_mb`, `figure_source` | the MiB it was opened with and where the number comes from (`history`, `partial`, `declared`, `family`, `cap`); 0 and null for a coordinator that books nothing |
| `peak_mb` | the measured peak; of a smoke stopped at its limit a partial one; null when unmeasured |
| `exit_code` | null when it did not exit by itself |
| `reason` | why it did not pass, or the proof that it is lost |
| `log_path` | its log; the file may be absent (nothing was written yet, or the disk refused it) |
| `queued_at`, `started_at`, `ended_at` | UTC, ISO 8601; the `ended_at` of a `lost` run is when that was seen, not when it died |

`parent_id` and `retry_of` may name a row that retention has removed. The texts are redacted, on one line and cut to a length.

## States

`queued` → `running` → one final state. A state never goes back and a final row never changes; triggers of the table refuse it from any writer.

| state | means |
|---|---|
| `queued` | the row exists; no process of the command does |
| `running` | the command was started |
| `passed` | exit 0, and nothing more: no verdict on a check |
| `failed` | another exit, more output than it may give, or it could not be started (`started_at` is null then) |
| `measured` | a smoke that only measured: an explicit `--smoke`, or an automatic one stopped at its limit, whose real run follows as a new row |
| `stopped` | ended from outside: its deadline (`reason` is `timeout`), a kill, the memory floor, or refused in the queue (`started_at` is null then) |
| `lost` | its holder, and its child when it had one, are proven gone with no end written: the outcome is unknown, never call it failed |

## Is a running row true

The CLI marks lost rows once per process, beside the first heavy command it runs, so between two commands a row can say `queued` or `running` after its processes died. A reader on
the same host decides for itself, with the CLI's own rule (`provenGone`), and never by age:

1. A process is gone when its pid is not alive.
2. It is gone when the process that now has the pid started more than 2 seconds after the recorded start. An earlier start is the same process: the
   record is written at or just after the start. When the start and the host's boot time moved by the same amount, the clock was set, and nothing is proven.
3. When the host does not tell the start, it is gone only if the host's boot time now reads more than 5 minutes after `boot`: two readings of one boot
   drift apart, and an earlier one is a clock set back. When the question itself failed, nothing is proven; ask again.

Ask for the starts of all rows in one call (`processStarts` of `cli/src/shared/process-table.ts`): on Windows each call starts a PowerShell, about 0.6 seconds for one pid or
forty. Asking once a minute for a pid already proven is enough; whether a pid is alive costs nothing and is read every time.

| holder | child | show |
|---|---|---|
| alive | any | the row's state |
| gone | alive | running, without a holder: nobody will write its end |
| gone | gone or null | stale: the next CLI command marks it `lost` |

A holder alive with its child gone is no fault: it measures and writes the end. A reader on another machine cannot decide, and says when it last read.

## Queries

Open the file read-only (`PRAGMA query_only = ON`), read in one short transaction, and look in `sqlite_master` first: a store that no CLI with the ledger
has opened yet has no table `runs`. Strings are in single quotes.

```sql
-- running now, and waiting in the order they asked (the pool serves them in its own: cli/README.md "Heavy-command governor")
SELECT id, project, kind, label, mode, reserved_mb, pid, pid_start, boot, child_pid, child_start, started_at FROM runs WHERE state = 'running' ORDER BY started_at;
SELECT id, project, kind, label, reserved_mb, pid, pid_start, boot, queued_at FROM runs WHERE state = 'queued' ORDER BY rowid;

-- the last 50 ends of a project
SELECT id, kind, label, mode, state, exit_code, peak_mb, reserved_mb, reason, started_at, ended_at FROM runs
WHERE project = :project AND ended_at IS NOT NULL ORDER BY queued_at DESC LIMIT 50;

-- a gate with everything below it, the gate first
WITH RECURSIVE tree (id, depth) AS (
  SELECT id, 0 FROM runs WHERE id = :gate
  UNION SELECT runs.id, tree.depth + 1 FROM runs JOIN tree ON runs.parent_id = tree.id WHERE tree.depth < 16)
SELECT tree.depth, runs.id, runs.parent_id, runs.kind, runs.label, runs.state, runs.peak_mb, runs.started_at, runs.ended_at
FROM tree JOIN runs USING (id) ORDER BY tree.depth, runs.queued_at;

-- the log of one run
SELECT log_path FROM runs WHERE id = :id;
```

A coordinator that died is `lost` while its children may still run: each row is judged by its own processes.

## The log

`<runtime>/host-<8 hex>/runs/<id>.jsonl`, in the folder named as the store without `.sqlite`. A server that opens a log takes the path from the row and checks that it lies in that folder. One
JSON object per line, appended as it happens; a reader that finds a last line without its end reads it again later.

```json
{"at":"2026-12-24T03:15:22.101Z","type":"event","level":"info","kind":"tsc","run":"9f3a1c7be2d04411","message":"started","fields":{"reservedMb":1200}}
{"at":"2026-12-24T03:15:40.377Z","type":"output","stream":"stdout","text":"src/a.ts(1,1): error TS2322"}
```

- An orchestrator (`starci app check` and every verb that runs its steps through `shared/orchestrate`) writes the steps it is about to run, in their order, before the first
  starts: `{"at","type":"plan","run","steps":[{"id","label","kind"}]}`. `kind` is the kind of heavy work where the plan states it, `judge` for a step that starts nothing itself, and
  absent otherwise. The steps a judge asks for later are one more such line. `starci check` and `starci lane gate` write such a line too; `lane batch` has none, because what it
  gates depends on which half of a batch turns red. The lines are in the file only, in the log of the orchestrator's own row.
- `level` is `info`, `warn` or `error`. The console prints the events, not the output, to stderr, each with the time of the host's own zone; under `--json` nothing.
- Blank lines and terminal control sequences are left out. A line longer than 8192 characters is cut and says so.
- A secret the harness's redactor knows reads `[redacted:<rule>]`. The redactor judges whole lines, so the last line of a command appears once the next one or the end comes
  when it could be the start of a secret.
- A log takes at most 1 MiB. Past the first 768 KiB the output is held in memory and its last 192 KiB written at the end, after an event that counts the lines left
  out. While such a command runs its log stands still, and `at` goes back once at that place.
- The log of a run whose holder was killed ends where it was; the row says `lost` and why.

It is not winston. The backend skeleton logs through winston because a server runs on and ships its lines; the CLI had no logging system to double, and a
run needs what winston's file transport does not give: lines on disk before `process.exit`, one file per run, a cap that keeps the start and the end, and redaction across the
chunks of a child's output.

## How long they stay

The newest 10,000 finished rows stay (`shared/state/history.ts`); an unfinished row is never removed and not counted. A log lives as long as
its row: the hourly clean-up (`pruneRunLogs`) deletes the logs whose row is gone. Copy a log to keep it.
