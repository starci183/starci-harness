# Several agents on one computer

For whoever starts agents, and for an agent whose command is slow. The page of the computer itself is [machine/computer](../machine/computer.md).

## Share out the work

- One agent, one branch, one list of files. Two agents never write the same file: the second brings a patch to the first.
- Reading and editing run side by side without a limit. What fills the machine is shared out by the coordinator: a whole lint, a whole type check, a build, a test on a database. The coordinator says who goes, and the brief says "named files only" for everybody else.
- A whole check runs once, on the joined tree, not once in each lane. Before it starts, ask whether a landing within the hour makes its result old. Then leave it.

## Land little by little

**`dev` is the centre.** Every other branch takes `dev` in and lands on `dev`: never on `main`, never on another branch. `main` takes only `dev`, and only after the whole `app check` is green on that commit. Both go on all day, so `main` stays close behind `dev`.

```text
lane/a ─┐
lane/b ─┼─► dev ── app check, whole and green ──► main
lane/c ─┘    └─► back into every branch still open
```

A branch lands as soon as one thing in it works by itself, the same day, and the rest goes on in a new branch from the new `dev`. Never collect finished branches for one large landing, and never start a branch from another that has not landed.

After a landing, once no other is under way, the coordinator moves `main` up, in a clean detached checkout of `dev`'s tip: `starci app push origin HEAD:refs/heads/main`. It runs the whole check first and pushes nothing when it is red: red is mended on `dev`, before the next branch lands. `main` is no release: a tag and production are [work/release](release.md).

Then the coordinator runs `starci lane gc` and goes through what it says of each worktree:

| It says | Do |
| --- | --- |
| committed, ready to land | land it now, the fewest files first |
| half done | leave the code as it is. Its session commits, takes the new `dev` in, and lands the part that works already |
| must take `origin/dev` in first | its session merges `dev` today: each landing it waits brings more conflicts. Nearly every file in conflict: look first whether the work is in `dev` already by another way |
| half done and no session works on it | ask its session or the owner: go on, or stop. Never throw it away yourself |

## Who goes first

| Turn | Work | How much at once |
| --- | --- | --- |
| 1 | what the owner waits for, and a red `dev` | everything it needs |
| 2 | the check and the landing of a branch that is ready | one at a time |
| 3 | a branch that others wait for | its own files only |
| 4 | everything else that is half done | its own files only; no build, no whole check |
| 5 | pictures, audits, tidying up | when nothing above runs |

When `starci host load` is red, the lowest turn stops first. Reading and editing never wait.

## Processor and memory: look before you wait

```sh
starci host load            # red: out of processor or memory; who has it, by worktree and command, the heaviest first, with the run that owns each
```

| You see | Do |
| --- | --- |
| a run of your own that is not needed now | end it: `starci lane kill <id> --execute` |
| a run of another session | write to that session what you saw and what waits for it; never end it yourself |
| a run nobody owns | `starci lane reap`, read the plan, then `--execute` |
| one command with a process for each core | run it for the changed files only (`--files`) |
| green, and the run stands still | it waits for a lock: `lane_locks` names the holder |
| the disk full | the section Disk of [machine/computer](../machine/computer.md) |

Say what you found in one line to the owner: which command, whose, how much. Never "the machine is slow".

## Worktrees

```sh
starci lane gc              # every worktree of the repository: may it go, and why it stays
starci lane gc --execute    # removes the ones that may
```

A worktree goes when its work is in `origin/dev`, nothing in it is uncommitted, no process runs in it, no other worktree uses its `node_modules`, and two hours have passed. Its branch stays. The checkouts of `main` and `dev` and one locked with `git worktree lock` always stay. The coordinator runs it after each landing and at the end of the day, whoever made the worktrees: the command judges, not a guess.

"Its .git is gone": a removal stopped half way. Look at what it still holds; nothing worth keeping: `starci lane gc --path <worktree> --execute`. Never remove a worktree by hand.

## Clean up after yourself

At the end of each task, and not only of the session:

1. End what you started, by the pid or the run you noted. Nothing of yours listens on a port any more.
2. Remove your containers and throwaway databases: `docker rm -f -v <name>`.
3. Landed: `starci lane remove <worktree> --execute`. Halfway: commit, keep the tree, report its path.
4. Delete your own files in the temporary folder.
5. An agent that has reported is closed by the one who started it, and its tree goes with its landing.

The coordinator, after each landing: `starci lane reap` too, read the plan, then `--execute`.

Any other thing you did not start you do not clean: name it in the report.
