# The committed check cache of the harness

The harness repository commits the verdicts of its own per-package checks in `.cache/`, keyed by content, the way an app commits its results in
`.starcistacks/cache/` ([project/check-cache.md](../project/check-cache.md)). The harness gate (`starci check`, both levels; `starci release gate` is its deprecated spelling), the lane gate that runs
it, and CI's plan reuse a green verdict whose key the tree computes now, and run everything else. Its one rule is the app cache's: a reused verdict is the
one a real run would produce now, and whenever the cache cannot prove that, the step runs. The code is `cli/src/core/release/check-cache.ts`; the record
writer, parser and hash combiner are `@starci/hfs`'s own (`packages/hfs/cache/jsonl.mts`, `hash.mts`), so both caches share one format. The slot is
`cache.check` of [hfs/harness.yaml](../hfs/harness.yaml).

## Layout and format

`.cache/check/<step>/<node slug>.jsonl`: one file per CI node and step, holding the green record of the last real run, one canonical JSON line in the app
record shape. A node is a CI node of `release affected`: a package folder (`packages/hfs` is `packages-hfs.jsonl`), `cli` or `app`. The steps are exactly
the per-node steps the harness gate and CI's `package (...)` job run:

| step folder | the gate step (core/release/gate.ts) | CI |
|---|---|---|
| `build` | `npm run build` | the package job's install and build |
| `declarations` | a built declaration names `.js` only | "Declarations name .js" |
| `types` | `npm run typecheck` | the harness job's typecheck |
| `bundles` | `npm run bundles:check` | "Bundle copies match the hfs build" |
| `lint` | `npm run lint` (the full level) | the harness job's lint (main) |
| `test` | `npm test`; the CLI's `node --test` over its build (the full level) | "Test" of the package job |

```json
{"data":{"parts":{"format":"harness-check@1","reads":"…","source":"…","steps":"1","tool":"node24 npm11"},"verdict":"green"},"findings":[],"hash":"…","path":"packages/hfs","step":"test"}
```

Only green verdicts are written: a red step writes nothing and runs again next time. The install and the light gates (the `gates` job of ci.yml, and
`check esm-dist` at the full level) keep no record: an install is preparation, and a light gate judges the whole tree.
`.gitattributes` marks `.cache/**` `merge=union`: two lanes that rewrote one file merge to two lines, the reader takes the one its key matches, and the
next write leaves one.

## The key

The key of a node's step is `combineHashes` over its parts, the node and the step:

- **source**: the tracked tree of the node and of every node in its closure, each file by git's blob id (the bytes a commit carries, alike on every host
  whatever its line endings; a file the work tree changed or git does not track yet by the id `git hash-object` gives it). The closure is every sibling
  the node can read, transitively and through cycles: what it requires, installs by `file:`, reads by relative path (`release affected`'s needs), or
  names by repository path. Files under `node_modules`, `dist` or `.cache` never join a key. Each node's lockfile lies in its own folder, so its slice of
  the pins and the version of every tool a step runs are in its source.
- **reads**: the tracked trees outside `packages/` the closure reads: a top-level entry a node's own files name by a path that climbs to the root
  (`../../../packages/hfs/runtime/knowledge/hfs/sops-recipients.yaml` in an hfs spec), and for the CLI every tree its verbs and tests open from the root (`CLI_READS` of
  `core/release/affected.ts`: contexts, ops, policy, skills, `.github` and the root documents).
- **tool**: the Node and npm majors the step runs on.
- **steps**: `STEPS_VERSION` of `check-cache.ts`, bumped in the change that alters what a cached step runs or how its verdict is read, so every record
  misses once. **format**: the record format.

A change to a package therefore reruns its steps and those of every node whose closure holds it, and keeps every other record.

## Who reuses what

- **The lane gate.** `starci lane gate` of a harness lane runs `starci check --level dev`, which trusts the work tree's records, as an app's host run
  does: a step with a green record under its key reports `reused`, and the installs and builds no running step needs are skipped with it, so a lane that
  touched one leaf package runs that package's steps alone. With `--push` a green gate commits the records it wrote (`chore(cache): harness check records
  (lane gate)`, `commitCacheRecords` of `cli/src/core/landing/lane-generated.ts`, which the landing runs again before it merges) before it pushes, so the lane lands its records with its code. The harness gate commits the records it wrote after every finished run, a check-only or red one too, and its last step is a
  clean tree: `git status --porcelain` must list nothing (`LANE_GATE_DIRTY_AFTER` names what it still lists), so a gate never leaves the worktree for the next gate's merge to trip on. A gate (any profile) also
  settles the records an earlier gate left modified before it merges `origin/dev`: when every tracked change is a cache record it commits them (`LANE_GATE_CACHE_DIRTY` when it cannot), and a merge git
  still stops on uncommitted files is `LANE_GATE_DIRTY` with the files, not a generic abort. A lane never
  edits a record by hand; `trackedWorkChanges` and the landing's cleanup count `.cache/` as records, never work.
- **The full gate.** `starci check --release` (`--level full`) trusts the committed records by the newest finished `cache-verify.yml` run of `main`, or of the
  gated sha: green, or none yet, trusts every record; a red run trusts every record but the steps it did not verify (below, "The nightly verify");
  an unreadable run list, or a red run whose verdict says anything else, trusts none and runs every step. The report's `cache:` line says which. `--fresh`
  ignores the cache at either level and rewrites the records.
- **A hotfix** (`starci hotfix land`) runs no gate ([authority/lanes.md](../authority/lanes.md) "Hotfix"), so it neither reuses nor writes a record: its
  change is a miss the next gate or CI runs, never a wrong verdict, since every key is content.
- **GitHub CI.** On the FAST level (a push of `dev`, a pull request into it) the plan job runs `release affected --cache-base <base>`, the base the run
  is measured from: a package whose every job step has a green record **at that base** under the key this commit computes gets `cached: "true"`, and its
  `package (...)` job runs no step. The commit's own records are a claim no CI has judged, so they are never reused there; they are checked, and a forged
  one fails the plan. The reuse pays where the plan widens beyond the diff (a change under `.github/`, a workflow change, a base that cannot be read):
  every package whose source is unchanged since a gate wrote its record is reused. The FULL level (`main`) runs every package job, since that job packs
  the tarball publish.yml ships.

## Forged records

`HARNESS_CHECK_CACHE_FORGED` is an error finding wherever a record is read (the gate, CI's plan, the nightly verify), and a forged record is never
reused:

- a line that is no record, a record whose node or step is not that of its file, one that is not green or carries a finding, or one whose hash its
  own parts do not make (an edit by hand);
- a record that says green under the key the tree computes while its step, run for real (`--fresh`, the nightly verify), ran red: it is removed.

## The nightly verify

`.github/workflows/cache-verify.yml` runs every night on the default branch and on `workflow_dispatch` on any branch: the full gate without the cache
(`starci check --release --fresh`). Every verdict is recomputed, a contradicted or edited record turns the run red, and the records the run writes that
the commit lacks are listed, never a failure (a hotfix lands without records). Its newest finished run is what the full gate's trust reads.

### The verdict of a red run

`check --fresh --verdict <file>` writes `starci/check-verdict`: the sha it ran on, `forged` (how many committed records it found forged or contradicted),
`unverified`, every cached step (`{dir, step}`) that ran red or was skipped behind a red install or build, so the steps that depend on a failed build are
named by the gate itself, and `reused`, how many cached steps it reused instead of running (0 under `--fresh`). The nightly uploads the file as the artifact `cache-verify-verdict`, red or green. When the newest run is red, the full gate
downloads it (`gh run download`) and decides:

| the red run's verdict | the full gate |
|---|---|
| names steps that did not verify, `forged` is 0, the sha is the run's | every record is reused except those steps' (they run, with the steps skipped behind a failed build); the `cache:` line lists them |
| `forged` above 0: a record's replay disagreed, or one was edited | nothing is reused: the security case, a record may be wrong anywhere |
| missing, expired, unreadable, another schema or another sha | nothing is reused |
| red, `unverified` empty, `forged` 0 and `reused` 0 (every cached step ran green: red for a light gate, which no record stands for and the full gate runs fresh anyway) | every record is reused |
| red, `unverified` empty and `forged` 0, but `reused` above 0 or absent (it does not show that every step ran) | nothing is reused |

Why only the named steps, and no walk over the nodes that depend on a failed node. A record's key holds its node's whole source closure (the node and every
node it can read), and the nightly recomputes every record for real, so each green verdict of a step already stands on the code of everything it reads. A failed
test, typecheck, lint, declaration or bundle check produces nothing another step consumes, so it says nothing about the records beside it. The one result another
step stands on is a build (a package's `dist`): when an install or build is red, the gate skips every step in that folder and in each package that needs it,
and those skipped steps are `unverified` in the verdict, so the dependents of a failed build are named by the gate itself. A closure walk would add nothing
and would cost the whole saving: in this repository every root-reading package (hfs, the CLI, most others) has every node in its closure, so any red step
would distrust their long test steps again. The code is `trustOf` of `cli/src/core/release/check-cache.ts`.
