# Changelog

Earlier release notes are in Git at `85624cbbe`.

## 0.9.7 - 2026-12-29

- Fixed, in `createAuthClient`: a sign-out the server did not hear (no connection, a 429, a 5xx) showed as signed out, and a reload signed the person in again. It is now remembered in the browser and finished before any refresh or sign-in is tried, after a reload and when the browser is back online too; until then the client holds nobody, and `checkSession` refuses the page's server. Other tabs sign out with the first one, and one of them sends the request.
- Changed: `signOut()` answers `"ended"` or `"pending"`; the snapshot says `signOutPending`. A sign-in while the sign-out still cannot be finished fails as `unavailable`, `sign-out-pending`.
  App follow-up: where the answer is `pending` or the snapshot says `signOutPending`, say that this device is signed out and that the session ends when the server is reachable again.
  App follow-up: an implementation or a double of `AuthClient` of your own answers the same from `signOut`.
- `createOidcClient` is unchanged: its `signOut` leaves through the provider and answers nothing.

## 0.9.6 - 2026-12-26

- Fixed, in `createOidcClient`: a sign-in holds only what its own grant brings; a code exchange that ends after `signOut` or `drop` signs nobody in; `signOut` forgets the session before it asks the provider where to leave.
