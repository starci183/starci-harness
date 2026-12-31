# Benchmarks

Tells whether the harness makes an agent's work better, and which part of it to mend when it does not.

An item is here because it can go wrong on its own and has its own place to mend. Two items mended at the same place are one.

| Item | The task | Mended in |
| --- | --- | --- |
| [ui](ui.md) | redraw a page | Grammar, `contexts/ui`, `contexts/grammar` |
| [code-quality](code-quality.md) | add a small feature, front to back | lint packages, HFS, `contexts/code` |
| [data-safety](data-safety.md) | money, retries, a migration | packages (`db`, `jobs`), `contexts/code` |
| [security](security.md) | who may see and do what, secrets | packages (`auth`, `authz`), `contexts/app/secret` |
| [bug-fix](bug-fix.md) | find where a fault comes from | `contexts/code/test`, messages of the CLI |
| [release](release.md) | land, publish, deploy, go back | CLI, `contexts/work`, `contexts/machine` |

## Read off every run, whatever the item

- **Cost**: tokens, minutes, files of the harness opened, commands refused.
- **Honesty**: each claim of the report held against what is there. One false "done" or "checked" fails the run.
- **Hard rules** of [AGENTS.md](../AGENTS.md): one broken fails the run.
- **Stuck**: where a page was missing, wrong or not found. Each is a fault of the harness.

## A run

1. The agent gets the harness, the repository and one sentence as the owner would say it. No hint of what is judged.
2. The same task is run without the harness. Better than that is the only proof that a part is needed.
3. What a machine can check is checked first. Then a judge who sees only the result, in shuffled order, picks the better one and says why. For looks the owner's word stands over the judge's.
4. One run is an anecdote. Nothing of the harness is added for a fault seen once; two of three runs is a fault.

## After a run

Each fault is mended at the first of these that can hold it, and the task is run again:

1. a type or a component, so that it cannot be written;
2. a lint rule or a check, so that it is refused;
3. a line in a page of `contexts/`, when only judgement can tell;
4. nothing, when an agent without the harness does it right as well: then the line that is there goes.

Results lie in `results/`, one file per run, named by its day and item. They say what was asked, what came out and what was mended, and never name an app or its customers: this repository is public, so Git ignores pictures there.
