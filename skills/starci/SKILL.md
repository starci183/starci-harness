---
name: starci
description: >-
  One code change the StarCi way, in an app or in the harness: open a lane, change, check, land on dev, remove the worktree.
  Only through an explicit /starci request or explicit native skill selection.
disable-model-invocation: true
---

# StarCi

One code change, from an open lane to a removed worktree. What may be edited, landed, published and asked of the owner is
[authority](../../contexts/authority/README.md) and [rule 5](../../contexts/harness/rules.md#hard-rules).

`starci` below is the CLI the lane is judged by ([lanes](../../contexts/authority/lanes.md#the-lanes-name-and-its-folder)).
`starci explain <word>` prints the flags of a command.

1. **Resolve** the harness checkout, its CLI and the repository of the change ([state](../../contexts/harness/state.md)).
2. **Read** the line of the job in [contexts/index/main.md](../../contexts/index/main.md) and settle what its constraints file lists, then the repository's declarations and concepts
   ([rule 10](../../contexts/harness/rules.md#hard-rules)). A change of the harness also reads [CONTRIBUTING](../../CONTRIBUTING.md) CONTRIB-21; of the Grammar,
   [its update pages](../../contexts/update/grammar/README.md); of a package version an app takes,
   [packages](../../contexts/authority/packages.md); of the CLI, [its structure](../../contexts/harness/cli.md).
3. **Open the lane.** `starci lane into` names the branch lanes land into. Then
   `git worktree add <lanes>/<lane> -b lane/<lane> origin/<that branch>`, `starci lane hooks` inside it, and the install
   (`starci npm ci` in each folder you will build).
4. **Change.** When a reader of the app can see it, follow [references/screen.md](references/screen.md).
5. **Check while working:** `starci app check` in an app, the package's typecheck, lint and touched specs in the harness. Commit.
6. **Land:** `starci lane gate --push --land` ([gate and land](../../contexts/authority/lanes.md#gate-and-land)).
7. **Look on dev** when the change is visible, after the app's dev sync:
   `starci app look --env dev --paths <route,...>` ([PROJECT-GALLERY-7](../../contexts/project/gallery.md#project-gallery-7-a-ui-change-is-drawn-coded-shot-then-reviewed-once) item 2b).
8. **Close.** The landing removes the worktree; when it prints `kept`, leave the folder and run
   `starci lane remove <worktree> --execute`. Report the dev sha and the worktree.
