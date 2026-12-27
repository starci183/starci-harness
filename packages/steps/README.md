# @starci/steps

Ordered steps of **one run on one machine**, kept in a file. Each step says how it is proven done, what a cut in the middle of it means and how often it is tried again. A run that was killed, stopped or lost its machine for a while goes on where it stood. No database, no queue, no service.

| take | when |
|---|---|
| **`@starci/steps`** | one program does a list of things in order on the machine it stands on, before or without any database: an installer, an upgrade, a restore |
| **`@starci/jobs`** | many pieces of work, over many machines, for a back end that runs: each is a row in its Postgres and any worker may take it |
| neither | one command that can simply be given again |

The words are the same in both: `repeatable`, `confirm` and `person` for what a cut means, a ladder for the tries.

Linux is what it is made for. It also runs on Windows, for whoever writes the steps. The core needs Node and nothing else; `@starci/steps/nest` gives it to a Nest program.

## A plan

```ts
import { LOCAL_LADDER, NETWORK_LADDER, ONE_TRY, createSteps } from "@starci/steps"
import type { RunPlan, Step } from "@starci/steps"

interface OpenInput { readonly port: number }          // the flags of the command; they are written down, so no secret
interface OpenValues { readonly version: string }      // what steps keep for the steps after them

const fetchPage: Step<OpenInput, OpenValues> = {
    id: "fetch-page",
    proof: "machine",                                   // the machine itself can say whether it is done
    onCut: "confirm",
    ladder: NETWORK_LADDER,
    isDone: () => fileHasDigest("/srv/page.html", DIGEST), // asked before every try and each time the run goes on
    run: async ({ signal, output, keep }) => {
        await download(URL, "/srv/page.html", { signal, onLine: output })
        await keep({ version: "3" })                    // in the journal before the next line runs
    },
}

export const openPlan: RunPlan<OpenInput, OpenValues> = {
    verb: "open",
    steps: [fetchPage, startServer, waitForAnswer],
    // a step that fails for good once `start-server` has begun: these steps instead of the rest
    waysBack: [{ after: "start-server", steps: [stopServer, startOldServer] }],
}
```

`proof` says what tells that a step is done:

| `proof` | done when | when the run goes on |
|---|---|---|
| `machine` | `isDone` says so. It is asked before each try and again after `run`; a step that ran while the machine says no is a failed one. `verify: false` leaves the second question out, for a look that costs much | it is asked again, whatever the journal says |
| `journal` | the journal says so | not run again |
| `none` | never | runs each time: a look, a value that lives in memory |

`onCut` says what a kill in the middle of `run` means:

| `onCut` | the run that goes on |
|---|---|
| `repeatable` | runs it again |
| `confirm` | asks the machine first and runs it only when it is not done; needs `proof: "machine"` |
| `person` | stops with exit code 3 until a person has looked and gives `--checked`. That word counts for one step. Such a step has one try (`ONE_TRY`) |

A step is tried again by its ladder **only** for a failure that is for a moment: an error whose `failureClass` is `"transient"`, or one wrapped in `asTransient(error)`. Any other failure ends the step at once. `LOCAL_LADDER` waits 3, 15 and 45 seconds, `NETWORK_LADDER` 5, 15 and 45 seconds, 2 and 5 minutes; `{ waitsMs }` is one of your own.

An `isDone` that cannot find out must throw. An answer of `false` means "I looked, and it is not done".

## Putting it together

```ts
const steps = createSteps({
    folder: "/var/lib/shop",      // the journal, the logs and the word about the holder; only its owner opens it
    program: "shop",              // the name in the commands it prints
    version: "1.4.0",             // stands in the journal, for a run a later version cannot end
    lockName: "shop",             // one run at a time on a machine by this name
    locale: "en",
    restart: [process.execPath, ...process.execArgv, process.argv[1]], // how this program is started again, for a run that goes on by itself
    words,                        // the texts, below
    environment: (name) => process.env[name],
})

process.exitCode = await steps.runs.start(openPlan, { input: { port: 80 }, events: false, detach: false, plans: [openPlan, closePlan] })
```

| call | does |
|---|---|
| `runs.start(plan, …)` | a new run; or the last one goes on, when it did not end and was asked for the same |
| `runs.resume(plans, …)` | goes on with the last run, or with `run`; `from` takes a step and those after it again; `checked` is the word of a person |
| `runs.release(plans, { run, … })` | a person has put the machine right by hand: the run that `holds` it is over |
| `reports.plan(plan, input, …)` | the steps, and for each whether the machine has it already. Runs and writes nothing |
| `reports.list(…)`, `reports.logs(plans, run, follow, …)` | the runs, and what one printed, live with `follow` |
| `reports.command(view, work)` | the frame of a command: a coded error of its work, such as a flag that is wrong, is told in words and answers 5 |
| `children.started(pid)` | names a program a step has started; the answer is called when it ended |
| `secrets.learn(value)`, `asker.ask(key, …)`, `asker.confirmWord(key, word)` | below |

`events: true` prints one JSON object for each line, `RunEvent`, for a program that reads along; every text is in it in both languages.

Exit codes: **0** done, **1** failed at a step, **2** failed and put back, **3** a person must look, **4** failed and not put back, **5** refused before a step, **130** stopped.

### In a Nest program

```ts
StepsModule.registerAsync({ isGlobal: true, inject: [MESSAGES, OPTIONS], useFactory: (words, options) => ({ settings: { words, ...options } }) })
```

`@InjectStepRuns()`, `@InjectRunReports()`, `@InjectRunChildren()`, `@InjectKnownSecrets()` and `@InjectSecretAsker()` give its parts.

### The texts

The package has the texts of its own (`STEPS_MESSAGES`, Vietnamese and English), to be merged into those of the program. The program adds, in both languages: `verb.<verb>.title`; `step.<id>.title` and `step.<id>.about` for each step; `errors.<CODE>`, `todo.<CODE>` and, when one command mends it, `command.<CODE>` for each coded error; `reveal.<key>`; `ask.<key>` and `ask.<key>.name`; and whatever it says with `say` and `warn`. `missingPlanWords(plan, bundles)` lists what is missing: hold it to `[]` in a spec, and `planFaults(plan)` too.

## What it holds to

- **What is written first is true.** A step stands in the journal as `running` before its first act, and as done before the next step begins. The journal is one file, written beside and put in place in one move, so a cut leaves the version before or the new one, never half of one.
- **A journal that cannot be written ends the run** before its next step, and says why (a full disk, a right that is missing). It is no failure of the step and starts no way back.
- **One run at a time.** The lock is a name the system hands out and takes back when its holder is gone, however it went. There is no lock file to judge or to delete. The name is known within one network namespace: a container has its own, so a program in it and one on the host do not see each other.
- **A program that outlives a killed run is waited for**, up to ten minutes, before the next run begins. It has to be named with `children.started(pid)`. Between the start of a program and that call lie a few microseconds in which a kill leaves it unnamed: name it in the same tick.
- **Going on is forward.** A run that was cut or stopped goes on with its steps. Only a step that failed for good starts a way back, and a way back that was cut goes on as one. A run stays on its way back to the end.
- **A way back may find out that it must not be taken** (somebody has used what it would take away). Name in `leavableUntil` the last step that may still say so; the step keeps what makes `applies` answer false. The run then takes no further step of the way and stands at the step of the plan that had failed, outcome `failed`; another verb may start unless something else holds the machine, such as an earlier way back that still applies. Once a step after `leavableUntil` has begun there is no leaving any more: a way that fails then holds the machine. The steps up to it must leave the machine as the plan left it when they say no, for the steps of the plan that are done are not done again; one that was cut runs once more for that.
- **An open run holds the machine** when its way back applies or is under way, when a step waits for a person, or while the plan's `holds(input, values)` answers true: another verb is refused until `resume` has ended it. Any other open run gives way to a new one, and that is before the first step of the new one: a check in the other verbs comes too late to keep it open.
- **`holds` is for a change that has no way back and must be brought to its end** (new data in, old work not closed yet). It lets the same verb in with another input, since what the run hangs on (a damaged file) may never work. The hold stays with the machine, not with the run: a second run that fails before such a change of its own, is killed, or is put back, leaves it as it was, and `resume` goes on with the first one again. It falls when a run that has made such a change itself ends well. A first run, with nothing left standing behind it, also lets go when `holds` answers false again. A person who has put the machine right by hand says so with `runs.release(plans, { run })`; it is refused for a run that can still go back or waits for a person.
- **A run may go on after a later one was put back.** What that way back undid (a pause, a stopped service) must then be found again, so in a plan with `holds` such steps have `proof: "machine"`: a step only the journal proves is not asked again.
- **A later version goes on with the run of an earlier one** when it still has the steps that matter. Where it does not (a way back whose step has another name now, a step only a person may repeat that is gone), it refuses with `STEPS_PLAN_CHANGED`, names the version that can end the run and leaves it open. A run that does not hold the machine, and whose missing steps may all be done again, goes on with the new steps. The id of a step is a word in a journal: keep it. The same goes for `holds`: a version that drops it can neither go on with a run held by it nor release that run; only the version that has it can.
- **The newest run is the one begun last**, though the clock was set back: an id is never below the one before.
- **Ctrl+C and SIGTERM** fire `signal`; a wait ends at once, a step when its work does, and no further step is taken. A second one ends the program there and then. A terminal that is gone stops nothing.
- **A secret the package was told of is masked** in every line and refused in `keep` and in the input. It is told by `secrets.learn(value)`, and by `asker` itself. It knows the value as it is, each line of it, and the whole of it as JSON, a URL and base64 write it. `keep` and the input refuse bytes. `reveal(key)` shows a value once on the screen and leaves it out of the log; `logs --follow` reads it from the machine by the plan's `revealed`.
- **What it was not told of, it writes down.** The text and the stack of an error without a code go into the log as they are ("Command failed: tool --password=..."). Not known are a value under six characters, also one that `asker` got; a part of a value, its hash, hex, or base64 of a longer text it stands in; and what was written before `learn` was called. So a secret never goes into an input, a kept value, the arguments of a program or the text of an error, and `learn` comes before the first step that could print it.
- **The private folder of a run** (`folder` of the context) is open to its owner alone, emptied before a run goes on and at every end. A killed run leaves it as it was until the next run begins, whichever that is. A plan that puts secrets on the machine takes them away in `cleanup`, which runs before a run goes on, at every end, and when a killed run gives way to a new one. That last needs the plan: hand all of them to `start` as `plans`. A folder that cannot be removed is named in a warning.

## Whom it trusts

- **Whoever may write the folder of the journal.** What a run reads back is believed: its input, its values, which steps are done. The package opens the folder for its owner alone (0700); the folder above it is yours to guard, and so is a copy you bring from elsewhere. A record that names another run than its folder does is refused.
- **A `journal` of your own.** It guards its records itself: who may write them, that the id of a record is the one that was asked for, and that a write is whole or not there.
- **Every program on the machine.** The name of the lock is free for anyone to take first, and then every run is refused; nothing is damaged by it.
- **One name, one folder.** Two programs with the same `lockName` and two folders never run at once, but neither sees the open run of the other. Give both the same folder.

## Good to know

- A secret typed by hand does not travel to a run that goes on by itself (`detach`): the step that asks for it stops and names the environment variable. Look for it before you detach.
- Once the last word of a run is written the run is over, and the same verb is a new run. After a cut, `resume` is the safe word: it answers "is over" where the verb would begin again.
- A step that fails for good and one that was killed are not the same for a way back: the first puts the machine back, the second goes on.
- `keepRuns` (50) runs are kept, and beyond them those whose change still stands.

## Specs of an app

`createSteps(settings, parts)` takes any part in place of its own: `journal`, `lock`, `processes`, `screen`, `clock`, `timer`, `ids`. A `timer` that calls back at once makes a ladder take no time.

## Working on the package

`npm test` holds types, lint and the specs. `npm run proof` starts real programs and kills them at every point they pass; the signals and the full disk need Linux:

```sh
docker run --rm --init --tmpfs /small:size=512k -e STEPS_SMALL_DISK=/small -v <checkout>:/w -w /w/packages/steps node:24-bookworm npm run proof
```
