# Tests and walks

A front end is proven by looking at it and walking it.

## Specs

1. A fault: the spec first, seen red for exactly that cause.
2. `starci npm exec -- jest --selectProjects unit --findRelatedTests <files>` in `be/`, never the whole suite; CI runs that.
3. Integration, e2e and contract run only on request, never in a hook, the gate or CI: `starci test integration|e2e|contract --spec <file>`, a real provider by `starci test live <spec>`, never by jest or npm (the keys come from custody).
4. For many runs, `starci test world up` first and `down` after (`status` says whether it stands).

- A claim about concurrency, crash, rights or recovery needs the real store or broker.
- Fake only providers outside, at the network edge. Read state back from the database.
- A spec that measures time takes `useTestWorld({ exclusive: true })`.

## Walking the running app

A journey is `.starcistacks/uat/<journey>.yaml`: `name`, `who`, `account` (names of secret variables), `before`, and `steps` of `do` and `see` in the words a person reads, no selectors or routes. It never messages a real person, pays or touches production.

1. The stack must run the commit you mean: `starci app stack status --env <dev unit>`, `starci lane pull-runner --status --dir <dev checkout>` says `synced`. Looking is free; starting it or migrating says [work/lane](../work/lane.md).
2. A script in your scratch folder, never in the app, with a picture per `see` at 390 and 1440, then `starci test uat <script.mjs> --journey <name> --env <dev unit> --forward <ports>`.
3. The verdict of each step goes into `result.yaml`; a step nobody saw is `skipped`.
4. Mend nothing during a walk; each failed step becomes a change of its own, walked again once it stands.

## A fault nobody can place

Read only: no edit, no restart, no row changed. If it hurts people now, tell the owner at once with the last version that worked.

Logs: `starci app stack logs --env <dev unit> --service <name>`; a server's are the owner's to open. What only shows over time: `starci test look` or a script that prints each request with its time.
