# Changelog

Versioned history starts at beta; earlier history is in git.

## 1.0.4 - 2026-12-17

- `EmptyOptions` (`Record<never, never>`): the options type of a module that takes none, so the configurable module's `isGlobal` extra stays `boolean`.

## 1.0.3 - 2026-12-16

- Align workspace toolchain pins (`eslint@10.17.0`) for release.

## 1.0.2 - 2026-11-25

- The concepts every StarCi app and package share: DomainError, the closed ErrorKind set, Outcome, the object guards and eachInOrder.
