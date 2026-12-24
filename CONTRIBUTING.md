# Contributing to the harness

Thank you for helping. This page is for people who read the repository on GitHub. The rules themselves are short yaml files under [contexts/update/](contexts/update/), one question each;
[contexts/index/main.md](contexts/index/main.md) leads to all of them, and an agent starts at [AGENTS.md](AGENTS.md).

## Set up

You need Node 24 and Git.

```sh
cd cli && npm ci && cd ..                 # installs and builds the CLI into cli/dist, which git never tracks
node cli/dist/main.js check loosening     # nothing weakens a check
node cli/dist/main.js check secrets       # nothing secret lies in the tree
```

A package under `packages/` is installed and built in its own folder; [packages/README.md](packages/README.md) says how.

## Make a change

1. Open an issue first for a new command, a new check, a new dependency or a change of structure: [who is asked](contexts/update/rule/owner-question.yaml).
2. Work on a branch from `dev`. Find your case in [contexts/update/](contexts/update/): [code](contexts/update/harness/change-code.yaml), [a command or a flag](contexts/update/harness/add-command-or-flag.yaml),
   [a rule or a check](contexts/update/harness/change-rule.yaml), [something under `contexts/`](contexts/update/harness/write-truth.yaml), [a flow or a hook](contexts/update/harness/write-flow.yaml), [a setting or shared state](contexts/update/harness/change-shared-state.yaml),
   [a removal or a new name](contexts/update/harness/remove-or-rename.yaml), or [the Grammar](contexts/update/grammar/).
3. Change the place that owns the fact, and leave no old form beside the new one: [one home](contexts/update/rule/one-home.yaml), [one change](contexts/update/rule/one-change.yaml).
4. Prove it with a spec that fails without your change: [proof](contexts/update/rule/proof.yaml), [which tests to run](contexts/update/rule/tests-to-run.yaml).
5. Raise the version of each package you changed and add its section to the changelog, in the last commit.
6. Open a pull request against `dev`. CI runs the full checks; after that, reaching `main` and npm is CI's work ([how](contexts/harness/publish/workflows.yaml)).

Never commit a secret. Report a vulnerability as [SECURITY.md](SECURITY.md) says, and be kind: [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).
