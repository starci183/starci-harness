# Changelog

Versioned history starts at beta; earlier history is in git.

## 0.9.5 - 2026-12-26

- Fixed: a late answer of the first check no longer replaces a newer sign-in. A sign-in, a sign-up and a sign-out cancel the running check, and take turns. Across tabs, a sign-in, a sign-up and a sign-out wait a short moment for a running refresh, and each of them now ends after `refreshTimeoutMs` like a refresh.
- Fixed, in `createOidcClient`: a late answer of a refresh no longer counts after a newer sign-in or a sign-out, and a request to the provider ends after 20 seconds. New: its option `refreshTimeoutMs`.
- Changed: a sign-in ends the session of the cookie it replaces. The client and the back end both take this version.
- Fixed: the browser's refresh and session read, and the server's session check, waited for ever on a back end that accepted the connection and never answered. A refresh now ends after 20 seconds and is sent once more at once, a session read after 10; a cut call rejects like a refused connection and signs nobody out. New: the options `refreshTimeoutMs` and `sessionTimeoutMs`.
- Fixed: a refused connection, a 429, a 5xx or an answer that is no grant showed as signed out before the first answer. In `createAuthClient` only 401 and 403 sign out now; `createOidcClient` shows a provider that cannot be reached as before, as signed out. New: `unreachable` on the snapshot (optional, so no type an app reads breaks) and `unreachable()` on a `SessionStore`; `renew()` tries again.
- Changed: a `subscribe` / `onChange` listener no longer receives `INITIAL_SESSION` with null when the back end could not be reached; it hears nothing until a grant or a refusal arrives.
  App follow-up: whoever waits for that first event to leave a loading page reads `unreachable` as below.
  App follow-up: an app that waits for `onChange` or for `signed-out` now stays in its first state while the back end is away. It shows that state itself: watch `getSnapshot().unreachable` (or `useAuthSession()`) and offer a retry that calls `renew()`; do not read a null `user()` as signed out while it is set.
  Also: a `fetch` passed to `createAuthClient` hands `init.signal` to the real one; a back end that sets `reuseGraceMs` keeps it at 30 seconds or more.

## 0.9.4 - 2026-12-25

- Removed: a sign-in start reads `returnTo` only; the older query value `next` is ignored and the person lands on the root. What the sign-in hands back (`next` of its completion) is unchanged.
  App follow-up: send `returnTo` to `/auth/google` and `/auth/github`; nivoos, miamia and starci-next do.

## 0.9.3 - 2026-12-24

- Changed: the README and a comment name the truth that answers, `contexts/<folder>/<question>.yaml`; what it does is unchanged. App follow-up: none.

## 0.9.2 - 2026-12-17

- Require `@starci/common@1.0.4`.

## 0.9.1 - 2026-12-16

- Require `react >=19` as a peer dependency and align dev `eslint` to `10.17.0`.

## 0.9.0 - 2026-12-11

- Added: a service-account admin client apart from the sign-in client. `OidcOptions.admin` (`{ clientId, clientSecret }`) is a confidential client with the realm-management roles, spoken to with the client credentials grant; without it the admin API still speaks as `client`'s own service account.
- Added: the admin operations an app had hand-rolled: `listUsers`, `getUser`, `findUserByUsername`, `findUsersByRealmRole`, `realmRolesOf`, `addRealmRoles`, `removeRealmRoles`, `setEnabled`, `setAttributes` (merges, `null` removes), `setTemporaryPassword` (`temporary: true`), beside `createUser`, `findUserByEmail`, `resetPassword` and `logoutAll`. `OidcHttpRequest.method` gains `DELETE`.
- Added: `OIDC_ERROR_CODES.NotFound` (`OIDC_NOT_FOUND`, kind `not-found`) for an account or realm role the provider does not have.
- Changed: `createUser` needs no email (`OidcNewUser.email` is optional) and no password; it takes `name`, `attributes` and `enabled`.
- Changed: `resetPassword` and `logoutAll` throw `NotFound` (not `Rejected`) for an account the realm lacks.
- Changed: `OidcClientRegistration.callbackUri` and `postLogoutUri` are optional, so a client that only uses the password grant, a refresh or a revocation names neither; the code flow and `logout` throw `ConfigurationInvalid` (`client.callbackUri`, `client.postLogoutUri`) when asked without one. An address that is given is still validated.
- Changed: `allowInsecureHttp` is documented and guarded for cluster-internal issuers. `http:` is admitted only for loopback names, `*.svc`, `*.svc.cluster.local` and the host names a new `insecureHttpHosts` option lists (which needs `allowInsecureHttp`); any other `http:` host is `ConfigurationInvalid` (`issuer`, or `insecureHttpHosts` for a bad list). `createIssuerVerifier` takes `insecureHttpHosts` too; `isInsecureHostAdmitted` is exported.
- Testing: `FakeOidcIssuer` serves the new admin endpoints (user list, read and update, realm roles and role mappings, attributes, temporary passwords that owe `UPDATE_PASSWORD` and so refuse the password grant), takes `adminClient` and `realmRoles`, and carries `admin` in `options()`.
- Specs: `src/oidc/admin-service.spec.ts` (every new call, the separate service account, accounts without an email, a password-only client), `src/oidc/options.spec.ts` (the host guard, `insecureHttpHosts`, optional addresses, `admin`).

## 0.8.1 - 2026-12-11

- Changed: the README no longer calls the server or its interfaces "lite" (h-no-lite); no code change.

## 0.8.0 - 2026-11-30

- Changed: the GitHub provider trusts only the primary address GitHub has verified (`GET /user/emails`, `primary && verified`). An account without one (an unverified primary, only a verified secondary address, only the public profile address, or no address list) is refused at the callback with `PASSPORT_PROVIDER_REJECTED`, and the app's `signInWithProvider` is never called, so no app signs in or links a GitHub account on an unverified address. Before, a verified secondary address was taken, and the public profile address was passed with `emailVerified: false`. A GitHub `ProviderProfile` now always carries a non-null `email` with `emailVerified: true`. The doors (`/auth/github`, `/auth/github/callback`), the state cookie (`auth_github_state`), the scopes and every Google export are unchanged.
- Specs: `src/server/providers/github.spec.ts` (the verified primary rule and each refusal), `src/server/providers/registry.spec.ts` (an unverified primary refused through the doors, the app never asked).

## 0.7.3 - 2026-11-25

- The sign-in of a StarCi app in one package: the lite NestJS module, the full OIDC client, the door contracts, the front-end clients and the test doubles.
- The OIDC injection tokens are registered under @starci/auth/oidc.
