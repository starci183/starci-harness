# StarCi harness bootstrap

**Before you plan, read source or run a command, read [contexts/index/main.md](contexts/index/main.md) whole.** It is the table of contents: it leads your job to
`contexts/constraints/<job>.yaml`, the list of what must be settled before you make anything, and to the domains that hold the answers. Then open only what those lines name.

- **Fill that list in your plan before you work.** Each need ends as found (the file named), free (a truth says `free:` and its bounds) or missing. What is missing is not
  invented and not done; look everywhere first, then ask ([contexts/harness/rules.md](contexts/harness/rules.md) rule 7).
- **No line of the index fits? Say so, never guess.** To look for a word or an id, search the text of `contexts/`.
- **The hard rules** hold for every task: [contexts/harness/rules.md](contexts/harness/rules.md). What your role may edit, commit, merge and push:
  [contexts/authority/README.md](contexts/authority/README.md).
- **In an app, its own word comes first**: `.starcistacks/application-stacks.yaml` whole, the README of each unit you touch, then `.starcistacks/concepts` (rule 10).
  A task that contradicts them stops and asks.
- **A job with a skill follows the skill**, step by step: [starci](skills/starci/SKILL.md) for all coding work, [design](skills/design/SKILL.md),
  [release](skills/release/SKILL.md), [deploy](skills/deploy/SKILL.md), [install-vps](skills/install-vps/SKILL.md). A procedure that has none is written as one, in a
  lane, before it is run.

This checkout is the runtime root: `starci` is `node cli/dist/main.js` after `npm ci` in `cli/`, and `starci explain` lists its commands. Tracked policy and templates
live in `infra/`, `contexts/lane/data/` and `.config.example/`; `.config/` (this installation, sealed envelopes) and `.runtime/` (state) are git-ignored and never lie in a
product repository ([contexts/harness/state.md](contexts/harness/state.md)). When you delegate or change directory, pass this checkout's path and the project root on.
