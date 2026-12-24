# StarCi harness bootstrap

This checkout, the **harness**, holds how StarCi work is done. What the work is about lies in the repository you were sent to. Take these nine steps in order, for every task.

1. **Read [contexts/index/main.md](contexts/index/main.md) whole.** It leads each job to its flow and each subject to its domain. It answers nothing itself.
2. **Find the base context**: the business, the repository, the files, how it works today. Go round the repository, its `.starcistacks` and its code until it is clear
   ([where, and when it is clear](contexts/every-task/base-context.yaml)).
3. **Cut the task into stages** ([how](contexts/every-task/stage.yaml)): another repository, another goal, or something that can only begin once the change is on `dev` is another stage.
   Something is wrong and nobody knows where it comes from: the first stage only finds out ([cause](flows/cause.yaml)), the next one mends it.
4. **Choose for each stage** one hook of `hooks/` and the flows of `flows/`. Go by the files that will change (`paths`) and by `when`, not by the words of the prompt; often it is several flows. The `when` in
   `hooks/start/` tells `worktree` from `small`; a stage that changes no file of a repository has only an end: `picture`, `report`, `release` or `healthy`. No flow fits: [flex](flows/flex.yaml).
   **`small` has no flow**: skip 5, 6 and 8, but open the truth of what you change before you edit.
5. **Gather the `guideline`** of all these flows. A line says what to know and in `where` the folder of `contexts/` that answers it. `code/be/error` is listed in `contexts/index/part/code/be/error.md`, a folder
   without a page of its own in the page of its domain, `contexts/index/part/<domain>.md`. Pick the questions that touch your task and open their yaml files: one holds a rule, or it says `free:` and what you may
   choose. `missing: stop` means nothing begins without an answer, `leave` that the rest may go on; `cli` is the command that does or checks that very thing.
6. **Fill the table in your plan**: the part, what must be known, where you found it, the result ([its form](contexts/every-task/needs.yaml)). Nothing is opened or changed before both parts are settled.
7. **Begin**: the steps of `hooks/start/<hook>.yaml`, once.
8. **Do the flows** one after the other, in the order of their `after`. You touch a file of another flow: add that flow and its guideline.
9. **End**: the steps of `hooks/end/<hook>.yaml`, once. The work failed or stops halfway: do what it says in `stopped`.

- **Something missing? Look on, never guess**: for a guideline the other domains, then a text search of `contexts/`; for the base context `.starcistacks`, then the code. When no place is left, ask the owner and say
  whether the business or the rule is missing.
- **The prompt goes against a rule? Stop and ask** whether the rule stays or changes for every place ([how](contexts/every-task/rule-conflict.yaml)).
- **The hard rules and what your role may do** hold all the time: [contexts/index/part/every-task.md](contexts/index/part/every-task.md).
- **Commands** stand in `flows/` and `hooks/`, each at its place; `--help` says its flags, and the line of a refusal says what to do. None names one for your step? Change nothing with it.
- **Another agent works for you?** Give it this checkout's path, the path of the repository and the paths of the rules, never their words.

**Words.** A truth is one yaml file of `contexts/`; inside `contexts/` a truth is named without that folder and without `.yaml`, as `every-task/stage`. A lane is one change on a branch `lane/<lane>` in a worktree of its
own; `<lanes>` is the folder where all of them lie ([where](contexts/lane/worktree/lanes-folder.yaml)). The dev checkout is the folder the running dev stack of an app is built from; a unit is `<env>/<stack>`
in `.starcistacks/`. The owner is the person whose repositories these are; the coordinator is the chat session the owner talks to.

`starci` is `node <this checkout>/cli/dist/main.js`, after `npm ci` in `cli/`; the lane of an app uses the one its own install brought. `.config/` (private settings) and `.runtime/` (state) lie in this checkout, are
ignored by git and never go into a product repository.
