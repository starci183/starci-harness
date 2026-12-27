# Changelog

Earlier release notes are in Git at `85624cbbe`.

## 0.9.6 - 2026-12-26

- Fixed, in `createOidcClient`: a sign-in holds only what its own grant brings; a code exchange that ends after `signOut` or `drop` signs nobody in; `signOut` forgets the session before it asks the provider where to leave.
