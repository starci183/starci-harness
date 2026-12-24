# Test

Which side carries tests, what an author tests and what it runs. How a back-end spec is placed, built and asserted
is [be/test.md](../be/test.md); the jest projects, doubles and coverage are `@starci/jest-preset`'s README.

## SHARED-TEST-1 The back end is tested; the front end has no tests

Tests live on the back end only, in the four jest projects of `@starci/jest-preset` (`unit`, `integration`, `e2e`,
`contract`) placed by BE-TEST-1. The front end has no spec file, test folder, runner configuration, test script or
test dependency. Run typecheck, lint and project checks for front-end changes. These checks may evaluate front-end
logic and compare actual output with expected output under [PROJECT-LINT-8](../../project/lint.md). Keep them in the
existing lint and project check mechanisms. For screens, also run UAT and obtain the owner's review.

Automated checks can catch a broken transformation or invalid layout before review. UAT covers the rendered
screen and interactions that those checks cannot observe.

R97 FE_NO_TESTS and R47 BE_TEST_TOPOLOGY enforce placement. The standalone `fe` profile in
[contexts/checks/quality.yaml](../../checks/quality.yaml) keeps typechecking and lint in the runtime tier and build and Sonar in CI.
The `be` and combined `app` profiles keep the back-end unit gate.

## SHARED-TEST-2 An author tests what it changed and runs only those tests

An author that adds or changes a back-end source writes or updates its spec in the same task, even when the goal does not
mention tests, and runs only the specs related to the files it changed, which hold every logic file it changed at the
app's per-file coverage. CI runs the whole unit suite. Integration, e2e and contract suites run only on request,
locally (R12), never in CI, a hook or a release gate. No test is skipped,
focused or weakened to pass (SHARED-LOOSENING-1).

Why: a scoped run keeps a task fast and deterministic; CI judges the rest after the push and a red CI becomes its own
scoped task.

```sh
cd be && npx jest --selectProjects unit --findRelatedTests <changed files>
```

R47 (`staged-spec-presence`, BE_UNIT_SPEC_NOT_STAGED) checks spec presence.
A named live-provider spec gets the keys its `useSandbox` declares from the app's
custody (`.starcistacks/<env>/<stack>` sealed members) in that run's environment only; seal a key there (`starci app secret set
<env> <member> <KEY> --from-host <KEY>`), never in a file or the spec; declare the keys as string literals, inline or in a `const` of the spec or
of a relative module it imports, so the harness can read them. An agent runs a live-provider spec only through the same run,
`starci test live <spec...>`. A run outside custody fails `TEST_WORLD_NOT_DECLARED`.
Report missing keys by name without exposing their values (`cli/src/core/testing/custody.ts`).

## SHARED-TEST-3 An author picks integration or e2e by what it proves

An app has four kinds (unit, integration, e2e, contract), and the difference between the two world kinds is
what the spec proves, never its size: an **integration** spec proves one module or capability, `useTestWorld({ modules })`,
through its real infrastructure, with no door of ours; an **e2e** spec proves a whole flow, `useTestWorld({ apps })`: it boots
the full app(s), seeds a real package through the app's deploy door, drives the app only through its external doors (HTTP, a
webhook, GraphQL), fakes only at the network edge and asserts persisted state ([be/test.md](../be/test.md) BE-TEST-12). An app runs both on its local db service; the
browser journey is opt-in ([project/production.md](../../project/production.md) "What CI runs"). Every one of them runs only when a
person asks (R12), and an e2e flow never replaces the wiring proof of the app.

Why: one rule for which kind a spec is makes its place and its runner mechanical, and a flow that reaches past the doors is
an integration spec in disguise.

Enforced by: R272 BE_APP_BOOT_PROOF_MISSING (the
wiring proof stays the gate), R47 BE_TEST_TOPOLOGY and BE_SPEC_WORLD_MISSING (every integration and e2e spec boots through
`useTestWorld` of the repository's world).

## SHARED-TEST-4 Integration and e2e run on the slots `.starcistacks` declares, exclusive specs alone, with a cache

When a person asks for an integration or e2e run, it is `starci test integration` or `starci test e2e` (or the app's `npm run test:integration`
and `npm run test:e2e`, the same run without the verb's report). The files of a kind run in parallel on as many world slots as
`.starcistacks/application-stacks.yaml` declares (`tests: { integration: { workers: n }, e2e: { workers: n } }`, one when absent: one file at a time);
a spec that declares itself exclusive (`useTestWorld({ apps, exclusive: true })`: a latency budget, a soak, a load run) runs alone after the parallel
batch. A spec file whose inputs are unchanged since its last green run is skipped and reported `cached`; only changed, new or previously red files
run. `--full` ignores the cache, `--spec <path>` runs one file regardless, `--workers <n>` overrides the declared workers for one run. The records are
the app's, committed under `.starcistacks/cache/test/<kind>/`; the declaration, the inputs, the records and the report are
[be/test.md](../be/test.md) BE-TEST-17. A task or lane runs a world suite only when it names one (SHARED-TEST-2), and then through this run, so a
repeated run costs the changed files only.

Why: the app declares the parallelism its machine can hold, the cache turns a repeated world run into the changed files, and one verb makes the
slots, the exclusive batch, the cache and the report the same for an agent and a person.

Enforced by: R12 (when a world suite may run); `HFS_STACKS_SHAPE` (the `tests` declaration); the run itself is `@starci/jest-preset`'s world runner and
`starci test integration|e2e`.
