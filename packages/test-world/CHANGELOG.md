# Changelog

Versioned history starts at beta; earlier history is in git.

## 2.2.8 - 2026-12-24

- Changed: the README and the comments name `starci test world up|down|status`.
- Changed: the usage and the refusals of the warm stack name `starci test world <up|down|status>`, where they said `starci app stack`.
- The package's own specs leave no temporary folder; what it does is unchanged.

## 2.2.7 - 2026-12-21

- Preserve the original Nest boot error in the assigned test worker when a provider fails to initialize.

## 2.2.6 - 2026-12-20

- Fix: app names in `apps` are kebab-case (`identity-api`, `career-api`); they were checked with the Postgres identifier pattern and refused. Postgres connection, database and schema names keep `^[A-Za-z]\w*$`.

## 2.2.5 - 2026-12-17

- Require `@starci/common@1.0.4`.

## 2.2.4 - 2026-12-16

- Require `@nestjs/common`, `@nestjs/core`, and `@nestjs/cqrs` `^11.0.0` as peer dependencies and align dev `eslint` to `10.17.0`.

## 2.2.3 - 2026-12-11

- The default stack of `up` and `down` is `.starcistacks/dev/app`, the dev unit of the stack `app` (PROJECT-STACKS-1, h-stacks-env-stack).

## 2.2.2 - 2026-11-25

- The shared e2e library of every StarCi back end.
