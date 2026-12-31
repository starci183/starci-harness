# {{project}} for agents

`<harness>` is the checkout of starci-harness on this computer.

- Before planning or editing, read `<harness>/AGENTS.md` whole, then the page its table names for your job, whole.
- Run the harness as `node <harness>/cli/dist/main.js`, or `starci` when linked. With no checkout on this machine run `npx starci-harness <verb>` with STARCI_LOCAL_ROOT set, and read the contexts in the folder of that package.
- Harness state lives under `<harness>/.runtime` or STARCI_LOCAL_ROOT, never in this repository; `.starcistacks/` here is product content only: the stacks and the Work.
