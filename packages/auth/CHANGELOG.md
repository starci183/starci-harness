# Changelog

Earlier release notes are in Git at `85624cbbe`.

## 0.11.2 - 2027-01-02

- Fixed: a sign-in with an address that has no account takes as long as one with a wrong password at every `bcryptCost`. It was compared at cost 10 always, so an app with another cost told by its answer time which addresses have an account.
  App follow-up: none at cost 10. After a change of `bcryptCost`, a password keeps the cost it was written with until the person sets a new one.

## 0.11.1 - 2027-01-01

- Fixed, in `createAuthClient`: while a sign-out waited, or a refresh was answered 429, every request that needed a token asked the door again at once, so a rate limit never let go. After a 429 or a 503 the client now leaves that door alone for the `Retry-After` it named (5 minutes at most). Without one, and after any other 5xx or a lost or cut connection, it pauses: `retryBaseMs` first, doubled each time up to 8 seconds. Meanwhile `renew()` and `accessToken()` send nothing and answer as for an unreachable server; nobody is signed out. A grant, a refusal or an ended sign-out ends the wait, and the browser's `online` event ends a pause.
- Changed: `signIn` and `signOut` skip the pause, but not a `Retry-After` of the logout door: then a sign-in fails as `sign-out-pending` and a sign-out answers `pending`, with nothing sent.
  App follow-up: an API on another origin than the page lists `Retry-After` in the `exposedHeaders` of its CORS options, or the browser hides it and the client only pauses. A spec that fails a refresh and calls `renew()` again moves the injected `now` past the pause first.

## 0.11.0 - 2027-01-01

- Removed: the entries `@starci/auth/client/react` and `@starci/auth/client/oidc`, with the types and codes only they used. No app imports them: a browser keeps its session with `createAuthClient`, and an outside identity provider is reached through the server.
- Removed: constants and helpers of `./server`, `./oidc` and `./client` that no app imports and the README does not name.
  App follow-up: find `git grep -nE "auth/client/(react|oidc)"`.

## 0.10.0 - 2026-12-31

- Removed: the option `google` of `AuthOptions` (list `google({...})` in `providers`), `AUTH_GOOGLE_STATE`, `AUTH_GOOGLE_STRATEGY`, `GoogleStateClient`, `GOOGLE_STATE_TTL_MS`, the type `GoogleCompletion`, `AuthFlows.beginGoogle` and `completeGoogle` (the doors keep theirs).
- Removed: `cookie.legacyPaths`, and the clearing of a refresh cookie on the old path `/auth`. A browser still holding one from a path other than the live one keeps it until it expires.
  App follow-up: find `git grep -nE "google:|AUTH_GOOGLE_(STATE|STRATEGY)|GoogleStateClient|GOOGLE_STATE_TTL_MS|GoogleCompletion|legacyPaths|flows\.(begin|complete)Google"`. `google: x` becomes `providers: [google(x)]`, `google: null` is dropped; read the strategy from `AUTH_PROVIDERS`; `flows.begin("google", ...)`. By hand; the type check names each.

## 0.9.9 - 2026-12-30

- Changed: The authentication guide cites the HFS rule for Passport ownership by name.
  App follow-up: none.

## 0.9.8 - 2026-12-30

- Fixed: several tabs refreshing one cookie at once signed the person out everywhere: within `reuseGraceMs` the request past the third racing one was taken for reuse and ended the session. It now gets an access token for the same session, with no new refresh token and no cookie write. A spent token presented after the window still ends the session, and a gone or disabled account is still refused.
- Changed: `AuthSessions.refresh` answers `RefreshedTokens`, whose `cookieToken` is `null` for such a request; `RefreshCookie.issue` then writes nothing, and the doors answer the same body as before.
  App follow-up: none for an app that goes through `AuthDoors`. Code of your own that calls `AuthSessions.refresh` writes no cookie when `cookieToken` is `null`.
- Changed, in `./testing`: `MemorySessionStore` runs one transaction at a time, as the row lock of `findTokenForUpdate` does.
  App follow-up: none, unless a spec opens a transaction inside another on this store; that now never settles.
- Added: `cookie.portOf` (the web origin) names the refresh cookie for the web port, and `refreshCookieName(name, webOrigin)` (`./server`, `./contracts`) answers that name. Without it, and for an origin without an explicit port, the name is unchanged.
  App follow-up: optional. An app that puts the web port into its cookie name itself passes `portOf: returnOrigin` instead and drops its own code; give a shooter or a session seeder that names the cookie the same name. Turning it on, or a name that differs from the app's own, ends each local session once.

## 0.9.7 - 2026-12-29

- Fixed, in `createAuthClient`: a sign-out the server did not hear (no connection, a 429, a 5xx) showed as signed out, and a reload signed the person in again. It is now remembered in the browser and finished before any refresh or sign-in is tried, after a reload and when the browser is back online too; until then the client holds nobody, and `checkSession` refuses the page's server. Other tabs sign out with the first one, and one of them sends the request.
- Changed: `signOut()` answers `"ended"` or `"pending"`; the snapshot says `signOutPending`. A sign-in while the sign-out still cannot be finished fails as `unavailable`, `sign-out-pending`.
  App follow-up: where the answer is `pending` or the snapshot says `signOutPending`, say that this device is signed out and that the session ends when the server is reachable again.
  App follow-up: an implementation or a double of `AuthClient` of your own answers the same from `signOut`.
- `createOidcClient` is unchanged: its `signOut` leaves through the provider and answers nothing.

## 0.9.6 - 2026-12-26

- Fixed, in `createOidcClient`: a sign-in holds only what its own grant brings; a code exchange that ends after `signOut` or `drop` signs nobody in; `signOut` forgets the session before it asks the provider where to leave.
