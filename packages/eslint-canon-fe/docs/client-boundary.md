# Client boundary

Law module: `client-boundary.mjs`. Catalogue: `fe-client-boundary` FE_CLIENT_BOUNDARY.

Every rule below is an error in `starciFeConfig`, but `client-no-server-import` and `no-server-action`, on in `starciPlainSourceConfig` alone (in an app HFS judges it); none can be switched off or suppressed inline.

## `starci-fe/client-no-server-import`

A `"use client"` file does not import `server-only`, `next/headers`, `next/server`, `next-intl/server` or a Node built-in (sub-check `FE_CLIENT_SERVER_IMPORT`).

**Invalid** (`src/components/blocks/Feed/index.tsx`)

```tsx
"use client"
import { cookies } from "next/headers"
```

**Valid** (`src/components/blocks/Feed/index.tsx`)

```tsx
"use client"
import useSWR from "swr"
```

**Finding code:** `FE_CLIENT_SERVER_IMPORT`

**Why:** A client component in `<file>` imports code that exists only on the server (`server-only`, `next/headers`, a Node module, a server-only module).

**Fix:** Read the data through an SWR hook of `hooks/swr` over an operation of `modules/api`; keep request-scoped server APIs in server components.

## `starci-fe/no-dangerous-html`

`dangerouslySetInnerHTML` only on `<script>`; never on a visible element (sub-check `FE_DANGEROUS_HTML`).

**Invalid** (`src/components/blocks/Feed/component.tsx`)

```tsx
<div dangerouslySetInnerHTML={{ __html: html }} />
```

**Valid** (`src/components/blocks/Feed/component.tsx`)

```tsx
<script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON_LD }} />
```

**Finding code:** `FE_DANGEROUS_HTML`

**Why:** `dangerouslySetInnerHTML` on `<tag>` in `<file>`: an arbitrary string becomes executable HTML.

**Fix:** Render content as elements; only a `<script>` carrying JSON-LD or theme code from an app constant may use it.

## `starci-fe/response-cookie-attributes`

A cookie written through Next's response cookies (`response.cookies.set`, `(await cookies()).set`, found by the method's declaring class `ResponseCookies` of `next`, never by a name) states `httpOnly` as a literal, carries `secure` and has `sameSite` `lax` or `strict`. The options are judged by their TYPE, so an `as const` constant and a spread of it (`{ ...SESSION_COOKIE_OPTIONS, maxAge: 0 }`) keep their literals (`fe-cookie-attributes` `FE_COOKIE_ATTRIBUTES`).

**Invalid** (`src/app/api/session/route.ts`)

```ts
response.cookies.set(SESSION_COOKIE, token)
response.cookies.set(SESSION_COOKIE, token, { sameSite: "none", secure: true })
```

**Valid** (`src/app/api/session/route.ts`)

```ts
export const SESSION_COOKIE_OPTIONS = { httpOnly: true, sameSite: "lax", path: "/", secure: SESSION_COOKIE_SECURE } as const
response.cookies.set(SESSION_COOKIE, token, SESSION_COOKIE_OPTIONS)
```

**Finding code:** `FE_COOKIE_ATTRIBUTES`

**Why:** `<file>` writes a cookie without a literal `httpOnly`, without `secure`, or with `sameSite` other than `lax`/`strict`; a session cookie left to the defaults is readable by page script and rides cross-site requests.

**Fix:** Pass one `as const` options constant of the module that owns the cookie: `httpOnly: true` (`false` only for a preference page script reads), `secure` from `modules/config`, `sameSite` `lax` or `strict`.

## `starci-fe/server-safe-entry`

A package entry declared in `exports` and written as `src/entries/<name>.ts` (`contexts/code/fe/boundaries/server-safe-entry.yaml`) is server-safe by definition: a Server Component imports it without the hook code of the package's root barrel entering the server graph. The machine walks the runtime import chain from the entry (a type-only import vanishes at build and is not followed) and stops at a module that opens with `"use client"`: that is a legal boundary a Server Component may render, and the walk does not look inside. It refuses a module reached without crossing a boundary that calls a hook (`use` plus an upper-case letter or digit) or `createContext` or re-exports a hook name, and a re-export of a non-component value (a plain function, constant or class) of a `"use client"` module, which a server caller receives as a client reference it cannot call (`FE_ENTRY_REACHES_CLIENT`). The finding sits on the entry and names the chain.

**Invalid** (`packages/app-ui/src/entries/isomorphic.ts`, where `Hooked` calls `useState`)

```ts
export { Hooked } from "../composites/Hooked"
```

**Valid** (`packages/app-ui/src/entries/isomorphic.ts`)

```ts
export { Tone } from "../leaves/Tone"
export type { HookedProps } from "../composites/Hooked"
export { Marked } from "../leaves/Marked" // "use client" leaf: a component behind a boundary
```

**Also invalid** (`markSource` is a plain function of the `"use client"` leaf)

```ts
export { Marked, markSource } from "../leaves/Marked"
```

**Fix:** Re-export only plain functions, constants, types, server-renderable components and the components of `"use client"` modules, and leave the hook-using names to the root barrel.
