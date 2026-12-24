---
name: starci
description: >-
  One code change the StarCi way, in an app or in the harness: open a lane, change, check, land on dev, remove the worktree.
  Only through an explicit /starci request or explicit native skill selection.
disable-model-invocation: true
---

# StarCi

One code change, from an open lane to a removed worktree. What may be edited, landed, published and asked of the owner is
`contexts/every-task/role.yaml` and `contexts/every-task/public-action.yaml`.

`starci` below is the CLI the lane is judged by (`contexts/lane/worktree/which-cli.yaml`).
`starci explain <word>` prints the flags of a command.

1. **Resolve** the harness checkout, its CLI and the repository of the change (`contexts/harness/state/project.yaml`).
2. **Find the base context** (`contexts/every-task/base-context.yaml`), then take the constraints of the job from [contexts/index/main.md](../../contexts/index/main.md) and settle each
   need (`contexts/every-task/needs.yaml`).
3. **Open the lane.** `starci lane into` names the branch lanes land into. Then
   `git worktree add <lanes>/<lane> -b lane/<lane> origin/<that branch>`, `starci lane hooks` inside it, and the install
   (`starci npm ci` in each folder you will build).
4. **Change.** When a reader of the app can see it, follow [references/screen.md](references/screen.md).
5. **Check while working:** `starci app check` in an app, the package's typecheck, lint and touched specs in the harness. Commit.
6. **Land:** `starci lane gate --push --land` (`contexts/lane/land/steps.yaml`).
7. **Look on dev** when the change is visible, after the app's dev sync:
   `starci app look --env dev --paths <route,...>` ([media/ui-change/look-on-dev](../../contexts/media/ui-change/look-on-dev.yaml)).
8. **Close.** The landing removes the worktree; when it prints `kept`, leave the folder and run
   `starci lane remove <worktree> --execute`. Report the dev sha and the worktree.
