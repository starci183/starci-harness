# Several agents on one computer

For whoever starts agents, and for an agent whose command is slow.

## Share out the work

- One agent, one branch, one list of files. Two agents never write the same file: the second brings a patch to the first.
- Reading and editing need no turn. A whole lint, a whole type check, a build and a test on a database do: the coordinator says who goes, and every other brief says "named files only".
- A whole check runs once, on the joined tree, never once in each lane.

## Land little by little

**`dev` is the centre.** Every other branch takes `dev` in and lands on `dev`: never on `main`, never on another branch. `main` takes only `dev`, after the whole `app check` is green on that commit. Both go on all day, so `main` stays close behind `dev`.

```text
lane/a ─┐
lane/b ─┼─► dev ── app check, whole and green ──► main
lane/c ─┘    └─► back into every branch still open
```

A branch lands the same day, as soon as one thing in it works by itself; the rest goes on in a new branch from the new `dev`.

After a landing the coordinator moves `main` up, in a clean detached checkout of `dev`'s tip: `starci app push origin HEAD:refs/heads/main`. It runs the whole check and pushes nothing when it is red: mend red on `dev` before the next landing. A tag and production are [work/release](release.md).

Then `starci lane gc`, and what it says of each worktree:

| It says | Do |
| --- | --- |
| committed, ready to land | land it now, the fewest files first |
| half done | leave the code. Its session commits, takes `dev` in and lands the part that works |
| must take `origin/dev` in first | its session merges `dev` today. Nearly all in conflict: look first whether `dev` has the work |
| half done, no session on it | ask its session or the owner; never throw it away yourself |

## Who goes first

| Turn | Work |
| --- | --- |
| 1 | what the owner waits for, and a red `dev`: all it needs |
| 2 | the check and the landing of a ready branch, one at a time |
| 3 | a branch that others wait for, its own files only |
| 4 | the other half done work, its own files only |
| 5 | pictures, audits, tidying up, when nothing above runs |

When `starci host load` is red, the lowest turn stops first.

## Processor and memory: look before you wait

```sh
starci host load            # red: out of processor or memory; who has it, the heaviest first
```

| You see | Do |
| --- | --- |
| a run of yours, not needed now | end it: `starci lane kill <id> --execute` |
| a run of another session | write to it; never end it yourself |
| a run nobody owns | `starci lane reap`, read the plan, then `--execute` |
| one command with a process for each core | run it for the changed files only (`--files`) |
| green, and the run stands still | it waits for a lock: `lane_locks` names the holder |
| the disk full | the section Disk of [machine/computer](../machine/computer.md) |

Tell the owner in one line which command, whose, how much.

## Worktrees

```sh
starci lane gc              # every worktree of the repository: may it go, and why it stays
starci lane gc --execute    # removes the ones that may
```

A worktree goes when its work is in `origin/dev`, nothing is uncommitted, no process runs in it, no other worktree uses its `node_modules`, and two hours have passed. Its branch stays; so do the checkouts of `main` and `dev` and one under `git worktree lock`. The coordinator runs it after each landing.

"Its .git is gone": a removal stopped half way. Nothing in it worth keeping: `starci lane gc --path <worktree> --execute`. Never remove a worktree by hand.

## Clean up after yourself

At the end of each task:

1. End what you started, by its pid or run.
2. Remove your containers and throwaway databases: `docker rm -f -v <name>`.
3. Landed: `starci lane remove <worktree> --execute`. Halfway: commit, keep the tree, report its path.
4. Delete your own files in the temporary folder.
5. An agent that has reported is closed by the one who started it.

The coordinator, after each landing: `starci lane reap` too. What you did not start you do not clean: name it in the report.
