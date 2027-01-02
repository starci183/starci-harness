# Changelog

Earlier release notes are in Git at `85624cbbe`.

## 2.4.0 - 2027-01-02

- Changed: the last run out removes the shared containers and their data. `starci test world up` keeps them for the runs that follow, until `down`. App follow-up: none.

## 2.3.0 - 2027-01-01

- Removed: names of the entry that no app and no package imports: the helpers behind the fakes, `INFRA_SERVICES`. Everything the README names stays.
- Removed: `AppOverride`; an app of `useTestWorld` is named (`["api"]` or `{ api: true }`). App follow-up: none.
- Changed: `RunKeycloak.clientSecrets` is always there. App follow-up: none.

## 2.2.14 - 2026-12-31

- Changed: comments name the pages of 2.0.0. The code is as it was.
  App follow-up: none.

## 2.2.13 - 2026-12-30

- Changed: The test world guide and source comments name the rules for test infrastructure.
  App follow-up: none.

## 2.2.12 - 2026-12-27

- New: the state file of a run lists the images it started (toxiproxy, the services, the siblings, the registry and k3s with a cluster), so the result cache of `@starci/jest-preset` 2.14.0 counts a moved image tag only when the world runs it. App follow-up: none.
