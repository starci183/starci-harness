# StarCi harness bootstrap

This checkout, the **harness**, holds how StarCi work is done; what the work is about lies in the repository you were sent to. The prompt, that repository and this checkout are all you start from.

**First: does the task change the code, data, server or design of an app or a package, or this harness?** A change on the owner's computer or on a server is one.

- **No**: answer or do it as you would anywhere, by that repository's own instructions if it has any; no index, no plan, no flow, no standard input. So is a question about code.
  Only what a rule says is answered from its truth, found through the index, and you name that truth.
- **Yes**: take these nine steps in order. Steps 2 to 6 write the five parts of your plan.

Secrets and public actions are held in both cases (`every-task/secret`, `every-task/public-action`).

1. **Read [contexts/index/main.md](contexts/index/main.md) whole.** It leads each job to its flow and each subject to its domain. It answers nothing itself.
2. **`prompt`** ([the form of the whole plan](contexts/every-task/needs.yaml)): the words as they stand, and what they ask for. One command on this computer or the dev stack that changes no file, no data and nothing a customer
   reaches needs no plan: name in your answer the flow you went by.
3. **`context`**: the business, the repository, the files, how it works today. Go round the repository, its `.starcistacks` and its code until it is clear
   ([where, and when it is clear](contexts/every-task/base-context.yaml)).
4. **`flows`**: cut the task into stages ([how](contexts/every-task/stage.yaml)) and list the files the first one changes, each with [the flow whose `paths` hold it](contexts/every-task/flow-of-file.yaml): go by the files, not
   by the words of the prompt; often it is several flows. None fits: [flex](flows/flex.yaml). Something is wrong and nobody knows where it comes from: the first stage only finds out ([cause](flows/cause.yaml)). Files of a
   repository change: one hook, by the `when` of `hooks/`; none do: no hook. **`small` has no flow**: what it needs of steps 5 to 9 stands in the hook.
5. **`strict`**: a page somebody wants new, redrawn or better looking is drawn first, by [creative/page](contexts/creative/page.yaml), before this step. Then settle the `guideline` of those flows, one line after the other. A line says what to know and in `where` the folder of `contexts/` that answers it, with a name in `<…>` for you to fill in
   ([what each stands for](contexts/every-task/placeholder.yaml)). Open that folder's page of the index: `code/be/error` has `contexts/index/domains/code/be/error.md`, a folder without a page of its own stands in
   `contexts/index/domains/<domain>.md`. Pick the questions there that touch your task, open their yaml files and read each to its last line, several in one call only when nothing of the output is cut; write the
   row, and only then take the next line. `cli` is the command that does or checks that very thing. A `model` folder is where you begin, no rule.
6. **`zone`**: what you decide yourself in this task, each thing with [what opened it](contexts/every-task/zone.yaml), the `creative` guide you make it by (`contexts/creative/`), and [the test](contexts/creative/made-up.yaml) that it is
   created and not made up. How a page looks and is arranged is open by itself: a type, a default, a lint and the `dna` of the family hold what must hold, and `creative/page` is how the rest is made. Of anything else, that no rule speaks of it opens nothing.
7. **Go round again**, for a rule brings a file, a file its flow and a flow its rules, until a round changes nothing in the plan. A plan that asks the owner something, or touches what weighs, is then read by another agent for what is wrong in it
   ([when, and how](contexts/every-task/plan-check.yaml)); settle what it finds. Then begin, with the `start` of the hook.
8. **Do the flows** one after the other, in the order of their `after`: the last step of one is done before the first edit of the next. A result calls for
   another flow, or you touch a file of one: steps 5 and 6 for it, before you go on.
9. **End**: [close the plan](contexts/every-task/report.yaml), each row with its `kept`, but for acts of a later step, and nothing new in the change that no row opened; then the `end` of the hook, and last the report. The work failed or stops halfway:
   the hook's `stopped`, and the report all the same.

- **Something missing? Look on, never guess**: for a rule the other domains, then a text search of `contexts/`; for the context `.starcistacks`, then the code. No place is left: a missing rule is a fault of the harness and the
  report names it, but not a missing rule about looks: that is yours; what only the owner knows or can do is asked, all at once ([how](contexts/every-task/owner-question.yaml)).
- **The prompt goes against a rule? Stop and ask** whether the rule stays or changes for every place ([how](contexts/every-task/rule-conflict.yaml)).
- **The hard rules and what your role may do** hold through every step: [contexts/index/domains/every-task.md](contexts/index/domains/every-task.md).
- **Commands** stand in `flows/` and `hooks/`, each at its place; `--help` says its flags, and the line of a refusal says what to do. None names one for your step? Change nothing with it.
- **Another agent works for you?** Give it this checkout's path, the path of the repository and the paths of the rules, never their words.

**Words.** A truth is one yaml file of `contexts/`; inside `contexts/` a truth is named without that folder and without `.yaml`, as `every-task/stage`. A lane is one change on a branch `lane/<lane>` in a worktree of its
own; `<lanes>` is the folder where all of them lie ([where](contexts/lane/worktree/lanes-folder.yaml)). The dev checkout is the folder the running dev stack of an app is built from; a unit is `<env>/<stack>`
in `.starcistacks/`. The owner is the person whose repositories these are; the coordinator is the chat session the owner talks to.

`starci` is `node <this checkout>/cli/dist/main.js`, after `npm ci` in `cli/`; the lane of an app uses the one its own install brought. `.config/` (private settings) and `.runtime/` (state) lie in this checkout, are
ignored by git and never go into a product repository.
