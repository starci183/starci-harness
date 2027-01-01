# Changelog

Earlier release notes are in Git at `85624cbbe`.

## 0.4.1 - 2027-01-01

- Security: the `ws` shipped inside the tarball is 8.23.4. 8.23.3 has an advisory of high severity, and an app's `overrides` cannot reach a bundled package.

App follow-up: raise the pin and make the lock entries of `@starci/kubernetes` anew.

## 0.4.0 - 2027-01-01

- Removed: names of the entry that no app and no package imports: the default limits, the label and annotation names and the name checks. Everything the README names stays.

## 0.3.1 - 2026-12-29

- Fixed: an app that pins `undici` 6 and the types of Node 22 got nested copies of both, which R14 refuses. The package now ships `@kubernetes/client-node` 2.0.3 and `undici` 8.14.1 inside its tarball.

App follow-up: raise the pin and make the lock entries of `@starci/kubernetes` anew, so that the entries of its client are marked `inBundle`. Take out any override of `@kubernetes/client-node` or `undici` that was only there for this.
