# StarCi harness bootstrap

This checkout is the runtime root. It holds how StarCi work is done; what the work is about lies in the repository you were sent to. Take these six steps in order, for every task.

1. **Read [contexts/index/main.md](contexts/index/main.md) whole.** It leads each job to its constraints and each subject to its domain. It answers nothing itself.
2. **Find the base context**: the business, the repository, the files, how it works today. Go round the repository, its `.starcistacks` and its code until it is clear
   ([where, and when it is clear](contexts/every-task/base-context.yaml)).
3. **Take the guidelines you need** from [contexts/constraints/every-task.yaml](contexts/constraints/every-task.yaml) and then `contexts/constraints/<job>.yaml`.
4. **Find where each one is** through the page of its domain, `contexts/index/part/<domain>.md`.
5. **Open the yaml file.** It holds a rule, or it says `free:` and what you may choose within which bounds.
6. **Fill the table in your plan**: the part, what must be known, where you found it, the result ([its form](contexts/every-task/needs.yaml)). With both parts settled, work.

- **Something missing? Look on, never guess**: for a guideline the other domains, then a text search of `contexts/`; for the base context `.starcistacks`, then the code. When no place is left, ask the owner and say
  whether the business or the rule is missing.
- **The prompt goes against a rule? Stop and ask** whether the rule stays or changes for every place ([how](contexts/every-task/against-a-rule.yaml)).
- **The hard rules and what your role may do** hold all the time: [contexts/index/part/every-task.md](contexts/index/part/every-task.md).
- **Commands**: a rule with steps names the command and its place in the order; `starci <command> --help` says its flags. No step names one? Change nothing with it.
- **A job with a skill follows the skill** step by step: [starci](skills/starci/SKILL.md) for all coding work, [design](skills/design/SKILL.md), [release](skills/release/SKILL.md),
  [deploy](skills/deploy/SKILL.md), [install-vps](skills/install-vps/SKILL.md).
- **Another agent works for you?** Give it this checkout's path, the project root and the paths of the rules, never their words.

`starci` is `node cli/dist/main.js` after `npm ci` in `cli/`, and `starci explain` lists its commands. `.config/` (private settings) and `.runtime/` (state) are ignored by git and never lie in a product
repository.
