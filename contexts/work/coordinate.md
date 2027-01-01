# Several agents on one computer

For whoever starts agents, and for an agent whose command is slow. The page of the computer itself is [machine/computer](../machine/computer.md).

## Share out the work

- One agent, one branch, one list of files. Two agents never write the same file: the second brings a patch to the first.
- Reading and editing run side by side without a limit. What fills the machine is shared out by the coordinator: a whole lint, a whole type check, a build, a test on a database. The coordinator says who goes, and the brief says "named files only" for everybody else.
- What lands next goes first. Before a whole check, ask whether a landing within the hour makes its result old. Then leave it.
- A whole check runs once, on the joined tree, not once in each lane.

## It is slow: look before you wait

```sh
starci host load            # processor and memory by worktree and command, the heaviest first, with the run that owns each
```

| You see | Do |
| --- | --- |
| a run of your own that is not needed now | end it: `starci lane kill <id> --execute` |
| a run of another session | write to that session what you saw and what waits for it; never end it yourself |
| a run nobody owns | `starci lane reap`, read the plan, then `--execute` |
| one command with a process for each core | run it for the changed files only (`--files`) |
| the processor idle and the run still | it waits for a lock: `lane_locks` names the holder |
| the disk full | the section Disk of [machine/computer](../machine/computer.md) |

Say what you found in one line to the owner: which command, whose, how much. Never "the machine is slow".

## Clean up after yourself

At the end of each task, and not only of the session:

1. End what you started, by the pid or the run you noted. Nothing of yours listens on a port any more.
2. Remove your containers and throwaway databases: `docker rm -f -v <name>`.
3. Landed: `starci lane remove <worktree> --execute`. Halfway: commit, keep the tree, report its path.
4. Delete your own files in the temporary folder.
5. An agent that has reported is closed by the one who started it, and its tree goes with its landing.

The coordinator, after each landing: `starci lane gc` and `starci lane reap`, read both plans, then `--execute`.

What you did not start you do not clean: name it in the report.
