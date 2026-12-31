# A change in a repository

One change is one lane: a branch `lane/<name>` in a worktree of its own. The checkout the app runs from belongs to the dev sync and the coordinator.

`<lanes>` below is `lanes.root` of the harness settings. `<branch>` is `dev`, unless the app's `devSync.repos` entry names another in `landInto`.

## Open it

```sh
git fetch origin
git worktree add <lanes>/<name> -b lane/<name> origin/<branch>
starci lane hooks                          # in the worktree, as is all that follows
starci npm ci                              # harness: in each package you will build
starci npm run build:modules --kind build  # an app that has the script, before lint or types
```

In an app, `starci` after the install is the worktree's own (`node_modules/.bin/starci`). In the harness use the build the coordinator names, never one of the tree you are editing for a hotfix.

## While you work

- Check only what you touched: its types, its lint, the specs that reach it. The gate runs the rest.
- `starci app check` builds nothing, and judges everything anew but the unit tests: a spec runs again when something it loads changed.
- Commit only your own paths; read `git diff --cached --stat` first.
- Where someone else's uncommitted work lies: no `stash`, `reset --hard`, `clean -f`, branch switch, or `checkout`/`restore` of a file with their lines. To move your edit out: `git diff --binary --output=<patch> HEAD -- <files>`, `git apply` it in a new lane, then `git apply --reverse` the same patch. A new file is copied.
- The dev stack is shared. Without being given it you may start one thing on it: one api of your back end, for as long as you look at it, on a free port of its own: `starci lane lock stack -- node <built main.js of the api>`. No web server. Never apply your migration to the shared database, and never edit, install in or restart the dev checkout.
- Never delete a worktree or `node_modules` by hand: either may be a link into what others use.

## Land it

The session working in an app lands its own lane; an agent it sent lands only if its brief says so.

```sh
starci lane gate <name> --push --land     # merges the newest branch, checks, lands one commit, removes the worktree
starci lane batch --push --land           # the coordinator, for several ready lanes at once
```

- Never push `dev` or `main` by hand. `land.unchecked` is the owner's switch: never turn it on.
- It said `landed unchecked, full check owed`: your report says so. The coordinator settles it with `--full` on the newest `dev`.
- It printed `kept:`: end the processes you started, by the pid you noted, then from outside `starci lane remove <worktree> --execute`.
- Nobody syncs, installs or restarts after a landing. Wait for `starci lane pull-runner --status --dir <dev checkout>` to say `synced`, then see the change work there.
- Read `ci` in `<lanes>/_land-status/<name>.json` before your last word: red is mended forward by a new lane, never reverted; unsettled is reported as `pending`.
- Stopping halfway: commit, keep the worktree, report its path and last commit.

## Hotfix

Only the coordinator, for a change that needs no thought and stays within 5 files and 200 lines: a word, a CSS value, a one-line bug. A new number that must first be weighed, or a behaviour the app did not have, is a lane.

It lands with **no check at all**. Edit the dev checkout, after `git status` shows nobody else's change in those files and no sync is at work:

```sh
starci lane hotfix --message "<what it fixes>" --only <path>   # one --only a path
```

It lands on `dev` and restarts what changed: see it work, and watch CI. If it grows past a hotfix, move the edit into a lane as above; if you give up, keep it as a patch and clear the checkout.
