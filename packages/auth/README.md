# @starci/auth

The sign-in of a StarCi app: one package, eight entries. An app issues its own identity (`./server`); `./oidc` verifies the tokens
of an external identity provider. Every provider and issuer lives here, so a new one is one file.

| entry | holds |
|---|---|
| `@starci/auth/server` | the NestJS module (`AuthModule.register` / `registerAsync`), the token signer and verifier (EdDSA, multi-key JWKS), rotating sessions, the sign-in budget, the refresh cookie, the passport flows, the sign-in providers (`google`, `github`, `defineProvider`) and the doors that run them, and the API-key strategy (`ApiKeyVerifier`, `issueApiKey`, `registerApiKey`) |
| `@starci/auth/oidc` | `OidcModule.register` / `registerAsync` (also `createOidc` without Nest): issuer discovery, the provider's JWKS with caching and rotation, the token verifier, `OidcPrincipalVerifier`, role mapping, `OidcClient` (authorization code flow with PKCE, state and nonce), `OidcTokenClient`, `OidcAdminClient`, `OidcBroker`, and the issuer presets (`keycloakIssuer`, `googleIssuer`, `githubActionsIssuer`, `createIssuerVerifier`) |
| `@starci/auth/client` | `createAuthClient`: access token in memory, one shared refresh, signed out only on 401 or 403, a time limit on the refresh and the session read |
| `@starci/auth/client/oidc` | `createOidcClient`: the browser half of a public OIDC client (PKCE redirect, callback, one shared refresh, the token in memory) |
| `@starci/auth/client/react` | `AuthProvider`, `useAuthSession`, `useAuthClient`, `useWhenSignedIn`, `useCooldown` (context and hooks over the client; no visual) |
| `@starci/auth/contracts` | door paths, wire codes, claim names and answer shapes both sides read, and the OIDC contract (algorithms, codes, claims, principal) |
| `@starci/auth/testing` | test keys, a fake clock, in-memory stores, `testAuthOptions`, and `FakeOidcIssuer` (discovery, JWKS, token, revocation and admin endpoints, in memory or on a socket) |
| `@starci/auth/migrations/*` | the session tables (`identity-sessions.sql`, `identity-refresh-raced-successors.sql`) |

### When the back end does not answer

In `createAuthClient` only an answer of the back end signs a person out (401 or 403 on the refresh door). A refused or cut connection, a 429, a 5xx or anything that is neither a grant nor a refusal leaves `status` as it was (`loading` before the first answer) and sets `unreachable` on the snapshot; no event is sent. `renew()` is the way to try again: a grant signs the person in, a 401 signs them out, and listeners that have heard nothing yet then hear it. `useAuthSession()` and `watch` see the field; a `subscribe` listener does not. `user()` answers null meanwhile, so read `unreachable` before treating null as signed out.

A `signOut()` that the server does not hear answers `pending` (else `ended`). The client holds nobody, keeps a note in `localStorage` and in a flag cookie of the page's origin, and asks the logout door again before any refresh or sign-in, after a reload and when the browser is back online, until it answers; other tabs follow. The snapshot says `signOutPending` meanwhile, so that the page can say the session ends when the server is reachable, and `checkSession` refuses the request of such a browser.

The client stops waiting for a refresh after 20 seconds (`refreshTimeoutMs`) and for a session read after 10 (`sessionTimeoutMs`), and the call rejects with a `TimeoutError`, as a refused connection rejects. A slow back end says nothing about the session, and `checkSession` answers `unavailable`. A `fetch` of the app's own passes `init.signal` on.

A refresh rotates the token, so a cut one may have succeeded without the browser seeing the new cookie. The client sends it once more at once, also with `retryAttempts: 1`; the back end takes the spent cookie for a racing one within its `reuseGraceMs` (30 seconds) and gives it a successor. The limit is 20 seconds so that a back end needing 10 to 20 is not cut, which leaves 10 for the second send to arrive. A limit of 0 or `Infinity` cuts nothing. When that second send is cut too, the client stops; a try made later than the grace window after an unseen rotation ends the session, as a reload after a lost answer does.

Any number of tabs may refresh one cookie at once. Within the window one spent cookie gets at most four successors (the rotation and three racing ones); every further request is answered with an access token only, and its response writes no cookie, so the successor a sibling request set stays. `AuthSessions.refresh` says that with `cookieToken: null`, and `RefreshCookie.issue` then writes nothing. A back end that rotates and loses the answer of all four leaves the browser with the spent cookie: the next refresh after the window ends the session.

An app reaches the package only through its glue: `integrations/passport` (and `integrations/keycloak` for an external provider) in the back end,
`modules/auth/client.ts` in the front end (`be-auth-passport-owner`, `BE_AUTH_PASSPORT_OWNER`). The lint refuses `passport*`, `jose`, `bcryptjs`, `@nestjs/jwt`
and every other JWT library in an app.

The server throws one error class, `AuthError`; the OIDC side throws `OidcError`. Both are `DomainError`s of `@starci/common` whose
`code` is a wire code, with the `kind` they travel as.

## The back end: own sign-in

```ts
AuthModule.registerAsync({
    isGlobal: true,
    authenticator: IDENTITY_AUTHENTICATOR, // the token of the app's AuthAuthenticator, resolved from a global module
    inject: [SESSION_STORE, ACCOUNT_DIRECTORY, RATE_LIMIT_STORE],
    useFactory: (sessions, accounts, rate) => ({ ...parsedOptions, sessions, accounts, rate }),
})
```

The package reads no environment. The app parses its settings (`contexts/code/be/config/capability.yaml`) and passes typed options; secrets are passed as `{ reveal(): string }` holders or text. The app implements `SessionStore` over the tables of `migrations/identity-sessions.sql` (an app whose baseline holds the 0.2.0 tables adds `migrations/identity-refresh-raced-successors.sql`), `AccountDirectory` over its account doors (in a StarCi app, the managed `persistence/account-doors.port.ts` over the SECURITY DEFINER `be_auth_*` functions of the baseline), `RateCounter` over its shared counter, and `AuthAuthenticator` (the password and provider decisions) using `AuthPasswords` and `SignInBudget.counted` from the module.

Key rotation: list the new key first with its private key, keep the old key with its public key only, deploy, and drop the old key once its access tokens have expired. Every listed key verifies and is published by `AuthSessions.jwks()`.

### Sign-in providers

```ts
import { github, google } from "@starci/auth/server"

AuthModule.register({ ...options, google: null, providers: [google({ clientId, clientSecret, callbackUrl }), github({ clientId, clientSecret, callbackUrl })] })
```

Each provider is served at `/auth/<id>` (`AuthDoors.beginProvider(id, exchange)`) and `/auth/<id>/callback` (`completeProvider`), with
`state` and PKCE (S256) kept in a signed, httpOnly cookie `auth_<id>_state` sent only to `/auth/<id>`, and a same-site landing path. The
`google` option of 0.5.0 still works and means `providers: [google(options.google)]`; naming Google both ways is `PASSPORT_PROVIDERS_INVALID`.
Google keeps its doors (`beginGoogle`, `completeGoogle`), its cookie (`auth_google_state`, the same signed `{ w, u, r, e, p: "google" }`
value) and its codes (`PASSPORT_GOOGLE_*`). Google calls `AuthAuthenticator.signInWithGoogle(profile)`; every other provider calls
`signInWithProvider(profile)` with a `ProviderProfile` (`provider`, `subject`, `email`, `emailVerified`, `name`, `picture`).

GitHub (`github(...)`, an OAuth app) asks for `read:user user:email`, takes the numeric account id as the subject (never the login) and the
primary address from `/user/emails` only when GitHub has verified it; an account without a verified primary address is refused
(`PASSPORT_PROVIDER_REJECTED`), so the app never signs in or links on an unverified one.

A next provider is one file that calls `defineProvider({ id, options, profileOf, strategy })`: `strategy(context)` builds a passport
strategy that keeps its round trip in `context.state` (an `OAuthStateClient`) and signs in through `signInWithProvider(context.authenticator, profile)`;
the module registers it under `id` and the doors serve it.

### API keys

A machine caller (a service, an MCP client, a CLI) authenticates with a key the app issued: `Authorization: Bearer <prefix><keyId>.<secret>`,
and `X-Api-Key: <key>` too when the verifier accepts it (a request naming both is refused). The app owns the table and the scope; the
package owns the key format, the hash, the compare and the refusals.

```ts
import { ApiKeyVerifier, issueApiKey, readApiKeyText, registerApiKey } from "@starci/auth/server"

// integrations/passport: the store is the app's port over its own key table; the scope is whatever the row holds
const keys = new ApiKeyVerifier<{ workspaceId: string }>({
    store: { findApiKey: (keyId) => credentials.findLive(keyId) }, // { id, secretSha256, revokedAt?, expiresAt?, scope } | null
    prefix: "", // optional, e.g. "nvk_", so a leaked key is recognisable
    acceptApiKeyHeader: false,
    logger, clock,
})
const principal = await keys.authenticate(request.headers) // { keyId, scope }, or throws AuthError PASSPORT_API_KEY_REJECTED

const issued = issueApiKey() // { id: a random uuid, secretSha256, key }; store id + secretSha256, show key.reveal() once
const registered = registerApiKey(await readApiKeyText(process.stdin)) // { id, secretSha256 } of a key made elsewhere
```

| step | rule |
|---|---|
| the key | `<prefix><keyId>.<secret>`: the id `[A-Za-z0-9_-]{1,128}` (a random UUID when issued), the secret 32 random bytes in base64url (43 characters; 22 to 256 accepted on register), at most 1024 characters in all; an optional fixed prefix `[A-Za-z0-9_-]{0,32}` |
| the lookup | the parsed key id through the app's `ApiKeyStore.findApiKey`; a malformed header or key never reaches the store |
| the compare | the SHA-256 of the secret against the stored hex SHA-256 with `timingSafeEqual` over 32 bytes; an unknown id is compared against a digest no secret has, so it costs the same; a stored value that is no SHA-256 is `PASSPORT_API_KEY_RECORD_INVALID` (internal), never a refusal |
| the record | after the secret matches, a key with `revokedAt` set or `expiresAt` at or before now is refused |
| a refusal | `verify` answers `{ kind: "refused", code: "PASSPORT_API_KEY_REJECTED", detail: { reason, keyId? } }` (reason `missing`, `malformed`, `ambiguous`, `unknown`, `secret`, `revoked`, `expired`); `authenticate` throws it as an `AuthError` (unauthenticated); the logger's `auth.api-key-rejected` carries the same detail, never the key or its secret |
| issue | `issueApiKey({ id?, prefix? })`: only `id` and `secretSha256` are stored; `key` is an `ApiKeyPlaintext` whose `reveal()` gives the text once and which prints, logs and serialises as `[api key]` |
| register | `registerApiKey(text, { prefix? })` keeps the id and the hash of a given key (the newline of a pipe trimmed); `readApiKeyText(stream)` reads it from stdin, bounded; any other text is `PASSPORT_API_KEY_MALFORMED` (invalid), whose context never holds it |

What the key may do (scopes, a holder's role, the workspace a call acts for, a rate) is the app's: it maps the principal's `scope`
and judges it after `authenticate`, in its `CredentialAuthenticator` behind `@Credential({ kind: "api-key" })` (`contexts/code/be/api-auth/api-key.yaml`).

### The refresh cookie's name

A browser keeps one cookie jar for every port of a host, so two stacks of an app on `127.0.0.1` with different web ports would share one
refresh cookie and sign each other out. `cookie: { name: "refresh_token", portOf: returnOrigin }` names the cookie for the web port
(`refresh_token_3000`); `refreshCookieName(name, webOrigin)` (also in `./contracts`) answers the same name for anything else that
reads the cookie, as a session seeder or a shooter does. An origin without an explicit port keeps `name`, so a deployed app's sessions
are untouched; without `portOf` nothing changes. Turning it on ends each local session once. The OAuth state cookies
(`auth_<id>_state`) are not named by port.

## The back end: an external OIDC provider

```ts
OidcModule.registerAsync({
    isGlobal: true,
    inject: [HTTP_CLIENT, CLOCK],
    useFactory: (http: HttpClient, clock: Clock) => ({
        ...keycloakOptions({ origin, realm, audience }), // or the parsed issuer, audience and role mapping
        client: parsedClient,
        http: { request: (request) => http.request({ correlationId: "identity-keycloak", ...request }) },
        clock,
    }),
})
```

Every provider request goes through the `OidcHttp` port, so the app's bounded HTTP client (`platform/http`) is the one door; without the port the platform `fetch` is used with the request's deadline.

| a bearer token | is checked by |
|---|---|
| the algorithm | pinned to `algorithms` (`RS256`) before any key is looked up; `none`, HMAC and unlisted algorithms are refused |
| the key | the JWKS of the discovered `jwks_uri`, selected by `kid`; cached 10 minutes; an unknown `kid` refreshes it at most once per 30 seconds (rotation); an unreachable provider keeps the cached keys for 24 hours |
| issuer, audience, expiry, not-before | the registration and the clock, with a clock skew of 5 seconds |
| the token type | an ID token or a refresh token presented as a bearer is refused (`typ` must be `Bearer`) |
| the roles | `realm_access.roles`, `resource_access.<client>.roles` of the mapped clients and the mapped flat claims; a claim of the wrong shape or past 128 roles refuses the token |

`verify` answers `{ kind: "ok", value: OidcPrincipal }` or `{ kind: "refused", code: "PASSPORT_ACCESS_TOKEN_INVALID", detail: { reason } }` (the code the verifier refuses with; the reason is for the log). A provider that cannot be asked and has nothing cached throws an `OidcError` of kind `unavailable`, which the app maps to a 503, never a 401. Endpoints a discovery document advertises are trusted only on the issuer's origin, over https, without credentials; `http:` is admitted only with `allowInsecureHttp`, and then only for a host that cannot be the Internet (see "Insecure http: developer machines and cluster-internal issuers").

`OidcBroker` (token `OIDC_BROKER`) is the one facade an app that keeps Keycloak behind its back end binds its identity port to: `passwordGrant`, `refresh`, `revoke`, `socialAuthorizationUrl` (`kc_idp_hint`), `exchangeSocialCode`, `createUser`, `findUserByEmail`, `resetPassword`, `logoutAll` (the realm admin API as the client's service account).

### Password-grant clients, the admin API and cluster-internal issuers

An API-only app (staff sign in with a username and a password the back end posts; nobody sees a Keycloak page) registers three things.

**A client that only uses the password grant** names no `callbackUri` and no `postLogoutUri`: `client: { clientId, clientSecret }`. The authorization code flow (`authorization`, `exchange`) and `logout` then throw a `ConfigurationInvalid` error naming the missing key, so the mistake is loud; an address that is given is still checked.

**A service account for the admin API**, kept apart from the sign-in client so the sign-in client holds no realm-management role: `admin: { clientId, clientSecret }`, a confidential client whose service account has the realm-management roles the calls need (`view-users`, `query-users`, `manage-users`; `view-realm` for the role calls). `OidcAdminClient` (`createOidc(...).admin`, token `OIDC_ADMIN_CLIENT`) takes its token with the client credentials grant, caches it until it is about to expire and renews a token the provider turns away once. Without `admin` it speaks as `client`'s own service account, as before.

| call | does |
|---|---|
| `createUser({ username, email?, name?, password?, attributes?, enabled? })` | creates an account; no email is needed, no password leaves it without a credential; a taken username or email is `EmailRegistered` |
| `listUsers({ first?, max?, search? })`, `getUser(subject)` | a window of accounts (100 by default, 1000 at most), one account or `null` |
| `findUserByUsername(username)`, `findUserByEmail(email)` | an exact match, case-insensitive, or `null` |
| `findUsersByRealmRole(role, { first?, max? })` | the accounts that hold the role directly; a role the realm lacks is `NotFound` |
| `realmRolesOf(subject)`, `addRealmRoles(subject, roles)`, `removeRealmRoles(subject, roles)` | the realm roles an account holds; adding skips the ones it holds, removing ignores the ones it lacks |
| `setEnabled(subject, enabled)` | locks or unlocks an account (a locked account's sign-in and refresh are refused) |
| `setAttributes(subject, changes)` | sets attributes by name and keeps the others (the provider's update replaces them whole, so the account is read and written back); `null` removes one |
| `setTemporaryPassword(subject, password)`, `resetPassword(subject, password)` | a temporary password (`temporary: true`: the provider asks the account to replace it, the `UPDATE_PASSWORD` required action) and a permanent one |
| `logoutAll(subject)` | ends every session of the account |

An account or a role a call names that the realm does not have is a `NotFound` error (kind `not-found`); a request the service account may not make is `Rejected`. A password grant is refused while the account owes a required action, so an app that signs in with the password grant alone and wants a "change your password first" state keeps it in an attribute (`setAttributes`) and sets the first password with `resetPassword`; `setTemporaryPassword` is for a realm whose people also sign in through the provider's own pages.

#### Insecure http: developer machines and cluster-internal issuers

An issuer inside a cluster has no ingress and no certificate: `http://keycloak.<namespace>.svc:8080/realms/<realm>`. That is a supported deployment, not only a developer convenience, but `allowInsecureHttp: true` is not a switch for any `http:` address. It admits `http:` (for the issuer, the registered addresses and every address the discovery document advertises) only for a host that is never the Internet:

- a cluster service name: `*.svc` and `*.svc.cluster.local` (`keycloak.nivo-control-auth.svc`);
- a developer machine: `localhost`, `*.localhost`, `127.0.0.0/8` and `[::1]`;
- a name the app lists itself in `insecureHttpHosts` (a bare host name, no scheme or port: a compose service `keycloak`, a short in-cluster name), which needs `allowInsecureHttp: true` too.

Any other `http:` host (`http://idp.example.com`, a private IP address, a name that merely ends in `svc`) is refused at registration as `ConfigurationInvalid` naming `issuer`. Set `allowInsecureHttp` from the issuer you configured (`issuer.startsWith("http:")`), never from an environment switch that could reach a public issuer. `createIssuerVerifier` takes the same two options.

```ts
createOidc({
    issuer: "http://keycloak.nivo-control-auth.svc:8080/realms/nivo-control",
    audience: "nivo-control-be",
    allowInsecureHttp: true, // cluster DNS: admitted because the host ends in .svc
    client: { clientId: "nivo-control-be", clientSecret }, // the password grant only: no callback address
    admin: { clientId: "nivo-control-admin", clientSecret: adminSecret }, // the service account with the realm-management roles
})
```

### Issuer presets

A preset is the trust of one issuer as data plus one claim mapping (`IssuerPreset`: issuer and its aliases, pinned algorithms, required
audience, where the keys are, required claims, `identityOf`); `createIssuerVerifier(preset, { http, clock })` verifies a token against it.
A refusal names its `reason` (`audience`, `expired`, `signature`, `claims`, `policy` with the `claim` the policy refused, ...).

| preset | verifies | yields |
|---|---|---|
| `keycloakIssuer({ origin, realm, audience, roles? })` | realm access tokens, keys from the realm's discovery document | the `OidcPrincipal` of the module's verifier |
| `googleIssuer({ clientId, hostedDomain?, requireVerifiedEmail? })` | Google ID tokens (`https://accounts.google.com` or `accounts.google.com`, RS256, Google's pinned key set), a verified address unless told otherwise | `GoogleIdentity`: the `GoogleProfile` with `hostedDomain` |
| `githubActionsIssuer({ audience, repository, repositoryId?, workflows?, refs? })` | GitHub Actions OIDC tokens (`https://token.actions.githubusercontent.com`, RS256, GitHub's pinned key set); the audience is required, the repository must match (and `sub` must name it), optionally the repository id, the workflow files of `workflow_ref` and the refs | `GitHubActionsRun`: repository, workflow, workflow path, ref, sha, run id, attempt, actor, event, environment |

The CI attestation of an app (a workflow run proving which repository, workflow, ref and commit it is) composes `githubActionsIssuer`
inside `integrations/keycloak`; there is no separate integration for it.

## Front end

```ts
// modules/auth/client.ts: the one instance
export const auth = createAuthClient({ apiOrigin: () => apiOrigin() })
export const auth = createOidcClient({ issuer: () => issuer(), clientId: "web", redirectUri: () => `${origin()}/auth/callback`, postLogoutRedirectUri: () => origin() }) // against an external OIDC provider instead
```

The OIDC client's `signIn()` redirects to the provider; the callback page calls `completeSignIn(window.location.href)`; `restore()` signs in again without a page after a reload; `accessToken()`, `renew()`, `headers()`, `subscribe`, `getSnapshot`, `watch` and `signOut()` have the shape of the session surface.

## Tests

`npm test` typechecks (the OIDC tree also under `--isolatedDeclarations`, `tsconfig.isolated.json`), lints and runs the `node:test` specs
under 90% line coverage, including the assignability of the OIDC verifier and client to the interfaces (`src/oidc/compat.spec.ts`).

```ts
const issuer = await FakeOidcIssuer.create({ audience: "api" })
const token = await issuer.mintAccessToken({ sub: "user-1", roles: ["member"] })
const ci = createIssuerVerifier(githubActionsIssuer({ audience: "api", repository: "o/r", endpoints: issuer.endpoints() }), { http: issuer.http })
```
