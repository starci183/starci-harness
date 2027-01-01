# StarCi harness

`contexts/` says which of several right ways is ours, `cli/` does the steps, `packages/` refuses what is wrong. Only the first is read.

1. **The work changes no code, data, server or design?** Do it as you would anywhere. The hard rules below still hold.
2. **Read the page of your job, whole**, and the page of each other job you touch. What it does not say is yours.
3. **Learn what the thing is about in its own repository, before its code**: `.starcistacks/concepts/README.md` and each concept your work touches, `.starcistacks/brand/brand.md` when people see it. Then `hfs.json` and the code.
4. **Call the CLI where the page names it**; `--help` says the flags, `starci app slot <path>` where a file lies. A verb with `--execute` is dry first: read its plan.
5. **Report** what stands and where it runs, what you saw working, what nobody looked at, what you decided yourself, and what only the owner can choose.

| You change | Read |
| --- | --- |
| a screen, its words | [ui/screen](contexts/ui/screen.md), [ui/words](contexts/ui/words.md), [grammar/core](contexts/grammar/core.md) or [grammar/offset-pop](contexts/grammar/offset-pop.md), as `sides.fe.grammar` of `hfs.json` says |
| nothing: you judge pictures of a screen | [ui/judge](contexts/ui/judge.md), and only it |
| front-end code nobody sees | [code/fe](contexts/code/fe.md) |
| back-end code | [code/be](contexts/code/be.md), and [code/jobs](contexts/code/jobs.md) for work that runs later, repeats or crosses services |
| a table, a migration, seeds | [code/data](contexts/code/data.md) |
| a test, a walk through the running app | [code/test](contexts/code/test.md) |
| a service, a port, an environment, `hfs.json` | [app/stack](contexts/app/stack.md) |
| a secret or a credential | [app/secret](contexts/app/secret.md) |
| a concept, a README | [app/docs](contexts/app/docs.md) |
| a brand, a picture, a shape | [app/brand](contexts/app/brand.md) |
| any file of a repository: worktree, landing, hotfix | [work/lane](contexts/work/lane.md) |
| nothing yet: you start agents, or the computer is slow | [work/coordinate](contexts/work/coordinate.md) |
| a library, a new version of the harness or a package | [work/package](contexts/work/package.md) |
| a release, a deploy, a rollback, a red pipeline | [work/release](contexts/work/release.md) |
| this computer | [machine/computer](contexts/machine/computer.md) |
| a server | [machine/server](contexts/machine/server.md) |
| the harness or the Grammar itself | [CONTRIBUTING.md](CONTRIBUTING.md) |

## Hard rules

- **Secrets.** Never open, print, commit or echo a file or a value that holds one. The CLI loads what a command needs.
- **The owner's yes, for the exact thing shown**: a server that serves customers, restoring or losing data, publishing to npm from a computer, a message or a post, an exception of a rule. The deploy a green tag starts by itself needs none; every `--execute` you type on a customer server does.
- **Never** force a push, skip a hook or a test, or widen an allowlist. The one exception is the coordinator's [hotfix](contexts/work/lane.md#hotfix).
- **Yours alone.** Others work on this computer: change, stop, stash or delete only what you started. Clean up what you started at the end of each task ([how](contexts/work/coordinate.md#clean-up-after-yourself)). An agent you start gets the paths of its pages, never their words, and no more rights than you have.
- **No versions side by side.** What replaces a thing takes its name, and the old one goes. Only an app that goes to its next major may hold a second form of something. A vendor's own names stay as the vendor writes them.
- **A question to the owner** is one short question, with a picture when it is about looks. The request goes against a page: ask whether the page changes for all.

`starci` is `node <this checkout>/cli/dist/main.js` after `npm ci` in `cli/`; in the lane of an app it is the one its own install brought. `.config/` and `.runtime/` lie here, outside git.
