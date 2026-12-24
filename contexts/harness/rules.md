# Hard rules

These hold for every role and every task. A rule with a gate names it; the others are held by review.

1. **No secret is read, printed or committed.** Never open a file that `contexts/lane/data/security.yaml` `neverRead` lists
   (`.env`, `secret.env`, keys, credentials); judge it by name.
   A verb that needs a credential gets it from the CLI's secret loader, which alone reads the keys
   `secretKeys` lists (`cli/src/core/config/secret-env.ts`). Never echo a token. `starci check secrets` and
   `release push` scan for leaks; this repository is public and tracks no secret envelope.
2. **No loosening.** No inline disable, `ts-ignore`, `NOSONAR`, skipped or focused test, `|| true`, `--no-verify` or
   widened allowlist. Change the code, not the gate. `starci check loosening` reads the tree as it stands; an exception lives only in `contexts/lane/data/loosening.yaml`, pinned to the exact lines of a fixture, template or detector file, or of a file a rule of the rule book covers, citing that rule,
   and so does the one exception that lowers a gate: its `branchProfiles`, the polish gates (lint, sonar, codecov) an app's
   branch profile may report or turn off on the branches it names, never main and never a safety gate
   ([contexts/project/lint.md](../project/lint.md) PROJECT-LINT-2).
3. **No stash, force or reset in a dirty tree.** Never `git stash`, `reset --hard`, `checkout -- .`, `clean -f`, a
   force push or a branch switch in a checkout that holds someone's uncommitted work. Work in your own worktree.
4. **Two tools never touch the same checkout.** Parallel agents or tools each write in their own checkout.
   A defect found outside your paths goes into your report.
5. **Releasing is routine once the checks are green; any other public action waits for the owner.** An approval is for the exact
   thing shown and lasts while its scope stays; silence and a question grant none, and calling a skill grants no permission. When the app's or the
   harness's checks are green (the gate its role runs, then CI), releasing, publishing through CI and deploying (a
   `deploy.auto` environment deploys itself; a manual deploy by a listed `deploy.dispatch` actor) run without asking the owner
   (a release must not stall while the owner sleeps). On the harness the whole chain runs by itself, with no human step: a green `ci` run of dev starts the train
   (`.github/workflows/promote.yml`, `starci release promote`: `starci check --release`, the release record, `release push`'s
   judgements, main fast-forwarded), main's green `ci` publishes (publish.yml), and publish.yml brings main back into dev
   ([contexts/project/branches.md](../project/branches.md) PROJECT-BRANCH-3; [CONTRIBUTING.md](../../CONTRIBUTING.md) CONTRIB-20). An app's
   release runs by itself too: once the CI of a landed `dev` commit is green, the dev CI watcher releases `dev`'s untagged version
   (`starci app auto-release`: `app check --release --execute`, then `app release push --execute`; PROJECT-BRANCH-1 item 6), and its tag CI
   deploys every `deploy.auto` environment. A failed step pushes nothing past itself and reaches the owner's channel as a failure to fix (.config.example/telegram.yaml `release`), never as
   a question. `release push --execute` and `app release push --execute` by the role that holds them (Debug, an app session) stay
   routine. Who pushes main, and after which checks, is [contexts/authority/](../authority/README.md). The safety stays: never a
   force push (rule 3), never a secret (rule 1), and no action outside the repository that the release flow does not define (a
   post, a message, a setting, a secret, a server step of its own): those still wait for the owner's yes. A red check is fixed,
   never released past.
   Not a routine release, and still the owner's: an hfs exception ([contexts/project/lint.md](../project/lint.md)), a
   major change of the manifest ([contexts/hfs/README.md](../hfs/README.md)), `--execute` on a managed VPS that serves
   customers (`contexts/machine/server.yaml`), restoring data or rolling back over a data loss window
   ([contexts/project/cicd.md](../project/cicd.md)), and `release publish --execute` from a workstation (CI publishes;
   the workstation is only the fallback).
6. **No examples.** The harness ships no example apps and no `examples/` tree. A behaviour is proved by its
   spec, and by a run of the built CLI against a scratch repository ([CONTRIBUTING.md](../../CONTRIBUTING.md) CONTRIB-1, CONTRIB-2).
7. **Settle what the job needs before you make it, and nothing from memory.** `contexts/constraints/<job>.yaml` lists what a job needs; go through that list
   in your plan before you work, and again after a context compaction. Each need ends in one of three ways:
   - **found**: a file you opened answers it. Look in the places the need names, then in another domain of [the index](../index/main.md), by a text search over
     `contexts/` in English and in several words, in the app's `.starcistacks/concepts`, and in the code as it is today. Name the file and its id; one part found
     (a button, a field) does not settle the others.
   - **free**: a truth says so in its field `free`, which names what you may choose and within which bounds. Choose, and ask nobody. Without that field it is closed.
   - **missing**: none of those places answers it. Do not invent it. Business rules or structure missing: stop and ask. A small thing missing: do the rest, leave
     that piece out and name it in your report with the question that would close it. The answer is written down as a truth, so nobody asks twice.

   A brief names the id and the file of every "never", "must" and "wait for" in it, in the words of the rule, and tells its reader to do the same: a subagent knows
   only its brief. A rule that was written down and still missed is mended as [mend-a-miss](../update/harness/mend-a-miss.yaml) says. Held by review.
8. **Machine actions are the harness's.** An agent never installs Playwright or browsers, or runs Docker by hand: a
   tester walking a screen writes a short Playwright script and calls `starci uat run`, which runs it in the image pinned in
   [contexts/lane/data/uat.yaml](../lane/data/uat.yaml) and keeps the playwright package inside that image, never in the product
   ([A browser walk](../checks/README.md#a-browser-walk)).
9. **The harness holds no app's business.** No source of this repository (`cli/`, `infra/`, `contexts/`,
   `packages/`, `skills/`, `app/`, `images/`, the templates and the root documents) names or encodes one app: no product
   or app name, no named third-party provider an app integrates, no business domain rule, and no rule, check, template,
   generator, fixture or example whose only reason is one app. The one exception is the name `nivoos`: it is an SDK other
   businesses build on, like a framework, and not one app's business, so the harness may name it. The harness holds the mechanism every app shares; what one
   app needs beyond it lives in that app's repository: its own rules and checks in its `ext/` folder, which the harness
   runs according to the selected gates, check level and scope ([contexts/project/lint.md](../project/lint.md)
   PROJECT-LINT-3; R381, R382, R402), and its own words, data model, naming and business rules in its
   `.starcistacks/concepts` ([contexts/project/work.md](../project/work.md) PROJECT-WORK-7). There is no extension point
   inside a package: a project rule reaches a package by naming its paths. To apply it: before adding anything here, ask
   whether a second, unrelated app would use it unchanged; when it would, write it with neutral names (`an app`, `item`,
   `gateway`) — and when it is a general runtime capability, birth it directly as a reusable `@starci/<name>` package under
   `packages/<name>` ([CONTRIBUTING.md](../../CONTRIBUTING.md) CONTRIB-22); when it would not, it goes to the app, and the harness gains at most the generic hook the app plugs into.
   A rule one app asked for stays when it is generic, with its examples neutral. Why: a business word in a shared rule
   makes every other app inherit one app's decisions, and an agent reads an example as the law. It is
   held by review: no check lists an app's words, because such a list would itself be an app's knowledge inside the
   harness.
10. **Read the repository's declarations, then its concepts, before its code.** Before any change in a repository, read
   that repository's `.starcistacks/application-stacks.yaml` whole (the gates it declares off and their reasons, its components,
   environments, ports, tunnel, secret members and backing services) and the `.starcistacks/<env>/<stack>/README.md` of every unit the
   task touches ([contexts/project/stacks.md](../project/stacks.md)); then its `.starcistacks/concepts`: `concepts/README.md` first, the
   `conventions` concept, then the concept of every folder the task touches, and only then the code
   ([contexts/project/work.md](../project/work.md) PROJECT-WORK-7). A task that contradicts a declaration (it needs a gate the app
   declares off, a port, a component or a service the stack does not declare) stops and asks the owner with both statements. They hold the persistent shared context of
   that repository: its terms, data model, naming and business rules, and the folders that hold them. A task that spans
   repositories reads each repository's concepts before editing it, and a brief names the concepts its reader opens.
   When that context changes, the concept is edited to the current truth in the same change. The rules of this tree are
   generic: they say how any app is built and never stand in for a concept or overrule one. A harness rule and a concept
   that cannot both hold are a contradiction put to the owner with both statements, and the concept stands until the
   owner answers. Why: an agent that reads the code first rebuilds the product's words and rules from the files it
   happened to open, and a generic rule applied over a concept undoes it silently; an agent that skips the stack declaration
   proves a gate the app switched off or starts a service on a port another one owns. Held by review, and R433
   (`HFS_CONCEPT_CONVENTIONS_MISSING`) keeps every app's `conventions` concept and its catalog row.
11. **Every reply to the owner says what the agent believes after checking.** Whatever the owner writes, a reply to him
   states what you actually believe after checking it, grounded in the code, the data or the settled decisions (the
   repository's concepts, rule 10). The settled architecture and prompts are the trusted core: do not float alternative
   directions, "if X later we could switch to Y" asides, or objections you do not hold. Agree when he is right and say
   why; disagree only with a real, present reason and its evidence; name the real cost of what you recommend. Change a
   position only for a new argument or fact, and name it. Why: the owner decides on what an agent tells him, so a reply
   that hedges, invents doubt or reopens a settled direction moves his decisions off what is true. Held by review.
12. **A question to the owner that has a shape is drawn.** When you ask the owner a question or a decision whose answer
   depends on how something looks or fits together (UI options, a flow, an architecture, a before/after, a comparison),
   show it as a picture, not text only: in Claude, the visualize widget (`show_widget`) or an Artifact; in Codex or
   ChatGPT, a rendered image or a small HTML page attached to the message. Draw the options side by side, mark the one you
   recommend, then ask one short question. A plain yes/no, a go-ahead or a credential step needs no drawing. Why: the
   owner decides faster and more surely on a picture of the options than on a description of them. Held by review.
13. **Keep front-end logic checks and test back-end behaviour.** Lint and checks enforce code patterns on both sides.
   The front end also keeps logic checks, including project checks that run front-end code and compare results. R97
   prohibits a front-end test suite. Review screens through UAT. On the back end, prove business facts such as access
   decisions and data integrity with tests that exercise the code. A rule checking a decorator cannot establish that
   the caller was refused. Follow [PROJECT-LINT-7 and PROJECT-LINT-8](../project/lint.md) and [SHARED-TEST-1](../code/shared/test.md).
   Held by review.
14. **The CLI changes or runs; reading is yours, and so is the order.** Read with the native tools, and take the command and the order from the contexts:
   [cli.md](cli.md) HARNESS-CLI-6 and HARNESS-CLI-8. An install, a build, a test, a lint and a container go through `starci npm` and `starci docker`
   ([cli/README.md](../../cli/README.md) "npm and docker"), never through npm or docker directly. Held by review.
15. **An app follows a new form by editing its code; no command converts it.** The harness has no command that turns an app into a new form
   and none that brings its files in line with a template. When a rule or a form changes, the check says what is wrong and what is expected, and
   the agent edits the app's code itself. Never offer such a command as the way out, in a message, a document or a plan. Database
   migrations are not meant: they change data, not code. Held by review.
