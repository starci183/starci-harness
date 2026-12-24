# StarCi harness bootstrap

This checkout, the **harness**, holds how StarCi work is done. What the work is about lies in the repository you were sent to. Take these nine steps in order, for every task.

1. **Read [contexts/index/main.md](contexts/index/main.md) whole.** It leads each job to its flow and each subject to its domain. It answers nothing itself.
2. **Find the base context**: the business, the repository, the files, how it works today. Go round the repository, its `.starcistacks` and its code until it is clear
   ([where, and when it is clear](contexts/every-task/base-context.yaml)).
3. **Cut the task into stages** ([how](contexts/every-task/stage.yaml)): another repository, another goal, or something that can only begin once the change is on `dev` is another stage, as the release or the review
   of a changed screen by another agent. Something is wrong and nobody knows where it comes from: the first stage only finds out ([cause](flows/cause.yaml)), the next one mends it.
4. **Choose for each stage** the flows of `flows/` and, when it changes files, one hook of `hooks/`. Go by the files that will change (`paths`) and by `when`, not by the words of the prompt; often it is several flows. The `when` of
   a hook tells `worktree` from `small`; a stage that changes no file of a repository has no hook. No flow fits: [flex](flows/flex.yaml).
   Whether a flow is needed may only show in the result of another, as `design` names the operations the code lacks: note it as possible, and take steps 5 and 6 for it when that result calls for it.
   **`small` has no flow**: skip 5, 6 and 8, but open the truth of what you change before you edit.
5. **Settle the `guideline`** of every flow of the stage before you that is certain, one line after the other. A line says what to know and in `where` the folder of `contexts/` that answers it, with a name in `<…>`
   for you to fill in ([what each stands for](contexts/every-task/placeholder.yaml)). Open that folder's page of the index: `code/be/error` has `contexts/index/part/code/be/error.md`, a folder without a page of its
   own stands in `contexts/index/part/<domain>.md`. Pick the questions there that touch your task, open their yaml files and read each to its last line, several in one call only when nothing of the output is cut;
   write the row, and only then take the next line. `missing: stop` means nothing begins without an answer, `leave` that the rest may go on; `cli` is the command that does or checks that very thing.
6. **The table stands in your plan** ([its form](contexts/every-task/needs.yaml)): the part, what must be known, where you found it, the result, and `kept`, empty until the end. Before the first edit each part
   of the base context and every line has its row. Its place is a yaml file you opened, or its `cli` as you ran it, never a folder or `about.yaml`; the result is each act it asks of the change, or the fact by which
   it is not touched. **The plan ends with the list of its files**, each with [the flow whose `paths` hold it](contexts/every-task/flow-of-file.yaml), as `hfs.json -> stack`. A flow you lack: step 5 for it.
7. **Begin**: the steps under `start` of `hooks/<hook>.yaml`, once. Without a hook go on with 8.
8. **Do the flows** one after the other, in the order of their `after`: the last step of one is done before the first edit of the next, and a drawing is committed before the code of its screen. A result calls for
   another flow, or you touch a file of one: add it, with steps 5 and 6, before you go on.
9. **End**: open the hook again and do the steps under `end`, once. Without a hook the last steps of the flows prove the work. Either way you close as [every-task/report](contexts/every-task/report.yaml) says, also when the
   work failed or stops halfway.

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
