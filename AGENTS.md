# StarCi harness bootstrap

This checkout is the runtime root. It holds how StarCi work is done; what the work is about lies in the repository you were sent to. Take these nine steps in order, for every task.

1. **Read [contexts/index/main.md](contexts/index/main.md) whole.** It leads each job to its flow and each subject to its domain. It answers nothing itself.
2. **Find the base context**: the business, the repository, the files, how it works today. Go round the repository, its `.starcistacks` and its code until it is clear
   ([where, and when it is clear](contexts/every-task/base-context.yaml)).
3. **Cut the task into stages** ([how](contexts/every-task/stage.yaml)): another repository, another goal, or something that can only begin once the change is on `dev` is another stage.
4. **Choose for each stage** one hook of `hooks/` and the flows of `flows/`. Go by the files that will change (`paths`) and by `when`, not by the words of the prompt; often it is several flows. The `when` in
   `hooks/start/` tells `worktree` from `small`; a stage that changes no file of a repository has only an end: `picture`, `report`, `release` or `healthy`. No flow fits: [flex](flows/flex.yaml).
5. **Gather the `guideline`** of all these flows. From each `where` go through `contexts/index/part/` to the yaml file that answers and open it. It holds a rule, or it says `free:` and what you may choose.
6. **Fill the table in your plan**: the part, what must be known, where you found it, the result ([its form](contexts/every-task/needs.yaml)). Nothing is opened or changed before both parts are settled.
7. **Begin**: the steps of `hooks/start/<hook>.yaml`, once.
8. **Do the flows** one after the other, in the order of their `after`. You touch a file of another flow: add that flow and its guideline.
9. **End**: the steps of `hooks/end/<hook>.yaml`, once. The work failed or stops halfway: do what it says in `stopped`.

- **Something missing? Look on, never guess**: for a guideline the other domains, then a text search of `contexts/`; for the base context `.starcistacks`, then the code. When no place is left, ask the owner and say
  whether the business or the rule is missing.
- **The prompt goes against a rule? Stop and ask** whether the rule stays or changes for every place ([how](contexts/every-task/rule-conflict.yaml)).
- **The hard rules and what your role may do** hold all the time: [contexts/index/part/every-task.md](contexts/index/part/every-task.md).
- **Commands** stand in `flows/` and `hooks/`, each at its place; `starci <command> --help` says its flags, and the line of a refusal says what to do. None names one for your step? Change nothing with it.
- **Another agent works for you?** Give it this checkout's path, the project root and the paths of the rules, never their words.

`starci` is `node cli/dist/main.js` after `npm ci` in `cli/`; the lane of an app uses the one its own install brought. `.config/` (private settings) and `.runtime/` (state) are ignored by git and never lie in a product
repository.
