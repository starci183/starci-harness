# Tier 2: a wave

A wave is one scoped round on the merged tree before a push. Merge ready branches first and run one round for the batch.

## The scope decision comes first

Before any command, write the scope decision, and keep it beside the run (the handoff's evidence, the merge commit body,
the release record):

1. **Diff:** `base..head` of the round.
2. **Changed files** in that range.
3. **Reach:** their reverse imports, plus what depends on them without importing them: generated files (database types,
   the GraphQL schema, i18n catalogs), migrations to types and integrations, schemas, catalogs and contexts a check reads,
   templates and configuration.
4. **Commands:** the exact commands with their file or suite lists: the lint and typecheck of the reached files, the
   tests related to the changed files, the named integration proofs, the specs of a CLI change and its run against a
   scratch repository (CONTRIBUTING.md CONTRIB-1).
5. **Skipped, and why:** every check left out and the tier that covers it.

Choose the cheapest command that covers the scope and run independent commands in parallel. Run the full set only when
the reach is everything.

## Reuse and repair

Reuse green rows whose inputs have not changed. Repair failures and rerun affected rows and their dependents.
