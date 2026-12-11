# Changelog

Versioned history starts at beta; earlier history is in git.

## 0.8.1 - 2026-12-11

- Changed: the README no longer calls the server or its interfaces "lite" (h-no-lite); no code change.

## 0.8.0 - 2026-11-30

- Changed: the GitHub provider trusts only the primary address GitHub has verified (`GET /user/emails`, `primary && verified`). An account without one (an unverified primary, only a verified secondary address, only the public profile address, or no address list) is refused at the callback with `PASSPORT_PROVIDER_REJECTED`, and the app's `signInWithProvider` is never called, so no app signs in or links a GitHub account on an unverified address. Before, a verified secondary address was taken, and the public profile address was passed with `emailVerified: false`. A GitHub `ProviderProfile` now always carries a non-null `email` with `emailVerified: true`. The doors (`/auth/github`, `/auth/github/callback`), the state cookie (`auth_github_state`), the scopes and every Google export are unchanged.
- Specs: `src/server/providers/github.spec.ts` (the verified primary rule and each refusal), `src/server/providers/registry.spec.ts` (an unverified primary refused through the doors, the app never asked).

## 0.7.3 - 2026-11-25

- The sign-in of a StarCi app in one package: the lite NestJS module, the full OIDC client, the door contracts, the front-end clients and the test doubles.
- The OIDC injection tokens are registered under @starci/auth/oidc.
