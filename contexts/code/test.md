# Tests and walks

Specs are the back end's only. A front end is proven by looking at it and walking it.

## Specs

1. A fault: the spec first, seen red for exactly that cause. A rule changed: change what the existing case expects only when the promise changed.
2. `starci npm exec -- jest --selectProjects unit --findRelatedTests <files>` in `be/`, never the whole suite; CI runs that.
   `JEST_PRESET_SHARED_STATE` beside a spec: it is green only alone, a library keeps what an earlier spec did; mend the spec that leaves it. `STARCI_SPEC_ALONE=1` before the command finds the spec that is green only after others.
3. Integration, e2e and contract run only on request, never in a hook, the gate or CI: `starci test integration|e2e|contract --spec <file>`, a real provider by `starci test live <spec>`, never by jest or npm (the keys come from custody).
4. For many runs, `starci test world up` first and `down` after (`status` says whether it stands). It refuses while another run holds it: leave it.

- Choose cases by what could break: a foreign owner refused and nothing written, two writers at once, a repeat, a failure halfway, a caller on the old contract.
- Assert the stored result and the answer, not that a method was called.
- A claim about concurrency, crash, rights or recovery needs the real store or broker. A unit double proves control flow only.
- Fake only providers outside, at the network edge; never override a guard or a provider of the app. Read state back from the database.
- A spec that measures time takes `useTestWorld({ exclusive: true })`.
- Keep `index.yaml` beside the integration, e2e and contract specs true: it says what to rerun when.
- Report what ran, and what was skipped or not run: that claim stays open.

## Walking the running app

A journey is `.starcistacks/uat/<journey>.yaml`: `name`, `who`, `account` (names of secret variables), `before`, and `steps` of `do` and `see` in the words a person reads, no selectors or routes. It never messages a real person, pays or touches production. Write what the app should do; what it does by mistake is no reason to change the file.

1. The stack must run the commit you mean: `starci app stack status --env <dev unit>`, `starci lane pull-runner --status --dir <dev checkout>` says `synced`. It is shared: looking is free; starting, restarting or migrating it is not yours unless given.
2. A script in your scratch folder, never in the app, with a picture per `see` at 390 and 1440, then `starci test uat <script.mjs> --journey <name> --env <dev unit> --forward <ports>`.
3. Open every picture yourself and write the verdict of each step into `result.yaml`. A script that ended green proved only that it ended. A step nobody saw is `skipped`.
4. Mend nothing during a walk; each failed step becomes a change of its own, walked again once it stands.

## A fault nobody can place

Read only: no edit, no restart, no row changed. If it hurts people now, tell the owner at once with the last version that worked.

1. See it yourself with the same route, account and input. It does not show: ask for them and the time.
2. Find the last good state: what landed, deployed or was set since (`git log origin/dev`, `starci app stack status`).
3. Halve by something seen, never by what is likely: request, answer, row, then who read or wrote it. Logs: `starci app stack logs --env <dev unit> --service <name>`; a server's are the owner's to open. What only shows over time: `starci test look` or a script that prints each request with its time.
4. The cause explains all you saw and the fault goes away without it. The fix then starts with a red spec. No cause: say what is ruled out, and the one reading that would decide.
