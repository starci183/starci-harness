# The structure of the CLI

Where a file of `cli/src` lies, what a command may do and which command calls which. How a verb is written (flags, output, exit codes) is
[cli/README.md](../../cli/README.md) "The verb standard".

The owner, 2026-12-24: "Cli là bộ công cụ lập trình mỗi cái lệnh nhỏ còn harness mới quyết định dùng cli nào thông qua context" (the CLI is a box of tools, each
command small; the harness decides through its contexts which one to use). Every rule below follows from that.

```text
cli/src/
  command/<group>/   one folder per command group: its commands, their helpers and specs
  command/<word>.ts  a command of one word that has no group (version, explain, doctor)
  shared/            what several groups use: heavy/, state/, orchestrate/, git, exec, errors
  main.ts            parses the command line and runs one command
  registry.ts        the list of commands
```

## HARNESS-CLI-1 cli/src holds four things

`command/`, `shared/`, `main.ts` and `registry.ts`, nothing else. A file that fits none of them is part of a command (its group's folder) or is used by several
groups (`shared/`).

Held by `starci check shape`: the slots `never.cli-elsewhere` and `never.cli-core` of [hfs/harness.yaml](../hfs/harness.yaml).

## HARNESS-CLI-2 A folder of command/ is a command group

Its name is the first word of its commands: `starci npm ci` lies in `command/npm/`. Files lie directly in the group's folder, with no folder below it. The groups are
the ones the slot `never.cli-group` lists; a new one changes the structure (HARNESS-CLI-9).

Held by `starci check shape` (that slot) and by `cli/src/command/check/registry.test.ts`, which compares each command with the file that defines it.

## HARNESS-CLI-3 Imports go down, never sideways

- A command imports its own group's files, `shared/` and packages. It never imports a file of another group: it calls that command as a step through
  `shared/orchestrate`, or what both need moves into `shared/`.
- `shared/` never imports `command/`, `main.ts` or `registry.ts`. What it needs from there, the caller hands in.
- A command never imports `main.ts` or `registry.ts`; the commands of the build are `context.verbs`. A spec may read the registry to judge it.

A type import, a re-export, `import()` and `require` count like an import.

Held by the lint rule `structure/imports` (`cli/src/command/check/structure-lint.ts`, run by `cli/eslint.config.ts`).

## HARNESS-CLI-4 A command is a tool or an orchestrator

- A **tool** does one thing itself.
- An **orchestrator** names steps and their order and does no work itself. It starts no process, writes no file and holds no copy of a tool's logic. The owner,
  2026-12-24: "app check phải orchestrate và call cli chứ ko viết lại logic, đấy là nguyên tắc" (app check must orchestrate and call the CLI, never write the logic
  again; that is the principle). Its definition says `orchestrator: true`; without it a command is a tool.

An orchestrator has two sorts of step. A **command step** names a command and its arguments, as a person would type them. A **judge step** decides from the results
so far: it may read, and it may ask for more steps. It starts no process and writes no source file. The steps run through `shared/orchestrate`.

Held by the lint rule `structure/orchestrator`. In the file that defines an orchestrator, and in every file of its folder that this one reaches, it refuses:

- anything from `node:child_process`, `node:worker_threads`, `node:cluster`, `node:sqlite`, `shared/heavy` and `shared/relay`;
- the functions of `node:fs` that do not only read, and the whole module (import the reading functions by name);
- the runners of `shared/exec` and `shared/git`. The named readers of `shared/git` (`changedFiles`, `currentBranch`) stay allowed: a plan needs them, and git answers them
  in milliseconds.

It also refuses a command that calls `shared/orchestrate` and does not say it is an orchestrator. A judge step is a function in these files, so the same line holds it.

Held by review, because no pattern shows it: a copy of a tool's logic, a tool of `shared/` or of a package called for work that is a step, and what a judge step of
`@starci/hfs` does inside that package. Cache and check records are hfs's own and it writes them; a judge step may cause that.

Bad, from `starci check` (`core/release/gate.ts`): the command that plans the steps also runs npm itself.

```ts
const npmStep = async (root: string, dir: string, kind: "tsc" | "eslint" | "test" | "build", script: string): Promise<StepRun> => {
    const folder = join(root, dir)
    const run = asToolRun(await runHeavy({ kind, label: `release gate: npm run ${script} ${dir}`, cwd: folder, argv: ["npm", "run", script] }))
    return { ok: run.exitCode === 0, output: tail(run.stdout, run.stderr) }
}
```

Good, the same work: the steps are named, `starci npm run` books and starts, and a judge reads what came back.

```ts
const steps: Step[] = [
    { id: "build", command: "npm run", args: ["build"], cwd: folder },
    { id: "test", command: "npm run", args: ["test"], cwd: folder, needs: ["build"] },
    { id: "verdict", after: ["build", "test"], judge: () => Promise.resolve(verdictOf(folder)) },
]
return orchestrate(steps, { call: context.call, label: "check" })
```

## HARNESS-CLI-5 A heavy child starts only through shared/heavy

A type check, a lint, a test, a build, an install, a browser run or a container build is started by `run()` of `shared/heavy` and nothing else: it books the memory,
writes the row and the log of the run, and stops it at its limit. A command that spawns such a child itself takes memory nobody counted.

Held by `starci check heavy-sites`.

## HARNESS-CLI-6 No command that only reads

A command changes something, runs something or checks something. The owner, 2026-12-24: "Mutate only mới chạy cli còn read thì tự xử" (the CLI only for what changes;
reading you do yourself). To read, open the file or use `git`, `gh`, `docker ps` or a query of the state database.

A command that judges is a check, not a read: something red makes it exit 1. Its definition says `effect: "read"` and `judges: true`. `version` and `explain` stay:
they answer about the CLI itself, which nothing else can.

Held by `cli/src/command/check/registry.test.ts`. That `judges: true` is true is held by review.

## HARNESS-CLI-7 One command, one name

No alias, no old name kept beside the new one, no flag that repeats another, no help text that offers an old spelling. A rename changes every caller, document and hook in the
same change ([CONTRIBUTING.md](../../CONTRIBUTING.md) CONTRIB-21).

Held by `cli/src/command/check/registry.test.ts` (a second command with the same spelling, handler or json schema; a summary that offers an old name) and by the lint of
`main.ts`, which refuses commander's `alias`. A second name with a handler of its own is held by review.

## HARNESS-CLI-8 The tool protects, the contexts decide

What protects the machine or the data lives inside the tool, because a caller can forget it: the memory pool, the record of a run, the refusal to delete a volume, the
dry run before `--execute`. Which command to use, when and in what order lives in the contexts and skills. A tool never refuses because another command should have
run first, unless its own work would break without it. Held by review.

## HARNESS-CLI-9 Adding a command, changing the structure

To add a command:

1. Ask whether it is needed: CONTRIB-21, then HARNESS-CLI-6.
2. Take the group its first word names. One command, one file: `command/<group>/<command>.ts` with its one `defineVerb`, listed in `registry.ts`.
3. Decide what it is. A tool does the one thing itself. Several existing commands in an order are an orchestrator: `orchestrator: true`. A check: `judges: true`.
4. A heavy child goes through `shared/heavy` and names its kind (`tsc`, `eslint`, `test`, `build`, `appBuild`, `install` or `uat`).
5. Write its spec beside it, `<command>.test.ts`: what it does, and what it refuses.
6. Write its line where a reader decides: the context or skill that says when to use it, and [cli/README.md](../../cli/README.md) for how it works.

The structure is this page, the CLI slots of `harness.yaml` and the two lint rules: a new group, a new folder of `cli/src`, a wider import, a command that only reads.
It changes only on the owner's word. The same change quotes the word with its date on this page and moves the page, the guard and its spec together. An
agent whose work does not fit stops and asks. Held by review.

## HARNESS-CLI-10 No command writes an app's code into another form

The owner, 2026-12-24: "K có luật migrate hay sync gì trò hiểu k? Tự sửa code thôi à" (there is no migrate or sync; you edit the code yourself), and "Trong đống cli mới của
harness mà có cli nào cần sync code, mirgrate code là bỏ nhé" (any command of the new CLI that syncs or migrates code goes).

- No command converts the files of an app to a new form, and none brings an app's files back to a template. A check says which file is wrong, the lines expected and the
  lines found; the agent edits the file. A missing file is shown whole. `starci app check` does this for every managed file.
- The words `migrate` and `sync` name no command, action or flag, except where what changes is not code: `app db migrate` (a database), `app data sync` (seed data),
  `app ci var sync` (the variables of a GitHub repository).
- `app scaffold` and `app add` create what is not there yet. `contexts anatomy --execute` writes the harness's own index.

Held by `cli/src/command/check/registry.test.ts` (the commands and their flags) and by `packages/hfs/src/main.spec.mts` (the actions behind `starci app`). That a command of
another name does not do the same is held by review.

`dev sync` and `dev sync-runner` break the word, not the rule: they bring a dev checkout to origin/dev with git, install and build. They become `lane pull` and
`lane pull-runner` when they move into `lane`, and are named in [policy/cli.yaml](../../policy/cli.yaml) until then. A plain run leaves no tracked file changed
(`cli/src/core/dev/sync.test.ts`). A run with a local overlay (`--local`, `devSync.local`) does change the pins of `package.json` and the lockfiles in the checkout; it commits
nothing, and the next plain run puts them back.

## Until cli/src/core is empty

The commands of before lie in `cli/src/core/` and move in one lane after nivoos v0.0.47. Until then:

- Every file `core/` held on 2026-12-24 is named in the slot `never.cli-core`. A new file there is red. A file that leaves takes its name off the list.
- Every command that breaks HARNESS-CLI-2, 4, 6, 7 or 10 is named in [policy/cli.yaml](../../policy/cli.yaml). A command that is not named is red, and so is a name that breaks
  nothing any more.
- Both lists end on 2027-01-31. A date that has passed is red.
- HARNESS-CLI-3 does not judge the imports of a file in `core/`, and lets a command import `core/`. `shared/` may not.

Never add a name to a list to make a check pass. Put the file or the command where it belongs.
