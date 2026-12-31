# Changelog

Earlier release notes are in Git at `85624cbbe`.

## 0.4.0 - 2027-01-01

- Removed: names of the entry that no app and no package imports: the validators, defaults and `runManagedDelivery`. Everything the README names stays.

## 0.3.0 - 2026-12-31

- Changed: the relay refuses an outbox row that names no consumer (`BUS_NO_CONSUMER`): the row stays pending, `onFailing` is told once and `onError` at every pass, and the rows beside it are sent.
  App follow-up: find rows with `select id, topic from <outbox> where consumers is null or cardinality(consumers) = 0` (match the column's type), and code that writes rows with `git grep -nE "consumers"`. Write their consumers or delete the rows, by hand, before the raise reaches that environment.

## 0.2.3 - 2026-12-30

- Changed: The bus uses @starci/nest-kit 0.2.11.
  App follow-up: none.
