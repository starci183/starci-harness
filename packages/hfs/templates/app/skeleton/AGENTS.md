# {{project}} for agents

`<harness>` is the checkout of starci-harness on this computer.

- Before planning or editing, read `<harness>/AGENTS.md` whole and take its steps in order. They begin with `<harness>/contexts/index/main.md`, and before the first edit every line of a guideline has its row in the plan.
- Run the harness as `node <harness>/cli/dist/main.js`, or `starci` when linked. With no checkout on this machine run `npx starci-harness <verb>` with STARCI_LOCAL_ROOT set, and read the contexts in the folder of that package.
- Harness state lives under `<harness>/.runtime` or STARCI_LOCAL_ROOT, never in this repository; `.starcistacks/` here is product content only: the stacks and the Work.
