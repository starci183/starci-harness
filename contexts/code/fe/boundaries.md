---
slots: [fe.app, fe.route, fe.feature, fe.components, fe.hooks]
---
# Boundaries

Which boundary handles a render failure or a wait, where the client boundary sits, where the client providers live,
and who writes a cookie.

## FE-BOUNDARY-1 Error, not-found and loading files mount a feature owner

`app/global-error.tsx` and every `error.tsx` are `"use client"` and render one `*ErrorPage` feature owner with
`onRetry={props.reset}`; every `loading.tsx` renders one `*LoadingPage` that draws that segment's page in skeleton
mode, the only page-level loading view ([README](README.md#data-status-of-a-region) FE-ERROR-1); every
`not-found.tsx` renders one `*NotFoundPage`; a `Suspense` always has a visible fallback.

Why: without a boundary a render error blanks the page; a boundary that writes its own markup is a second look of the
same failure.

```tsx
"use client"

import { AppErrorPage } from "@/features/pages/AppErrorPage"

type ErrorProps = { readonly reset: () => void }

/** Catches a render failure below the locale layout and offers to render the segment again. */
const ErrorBoundary = (props: ErrorProps) => <AppErrorPage onRetry={props.reset} />

export default ErrorBoundary
```

Enforced by: R53 (`no-null-suspense-fallback`; machine `error-boundary-missing`), R54 (`route-files-thin`), R91
(`route-slot-fixed-name`).

## FE-BOUNDARY-2 Server first; `"use client"` only where a slot allows it

Route files, page and layout owners and pure halves are server components; `"use client"` sits on a connected block's
`index.tsx`, an overlay entry, a leaf with intrinsic interaction, an error boundary, `app/[locale]/providers.tsx`,
`redux/ReduxProvider.tsx`, `modules/toast/toast.tsx` and a `hooks/effects/*SideEffect.tsx`; a client file never imports
`next/headers`, `server-only` or a Node built-in, and a module that does starts with `import "server-only"`. A directive (`"use client"`, `"use server"`) is the first statement of its module, above every import: anywhere below, it is an expression that does nothing and `next build` stops with "The 'use client' directive must be placed before other expressions".

Why: a client layout ships its whole subtree and catalog to every page, and a server module reached from the client
breaks the build or leaks a secret.

A package entry declared in `exports` (`src/entries/<name>.ts`, [folder.md](folder.md) FE-FOLDER-5) is server-safe by definition. A module
that opens with `"use client"` is a legal boundary: a Server Component may import and render it, it becomes a client reference, so the entry
may re-export its components and types and the check stops there without looking inside. Through any runtime import chain (a type-only
import vanishes at build and does not count) the entry reaches no module, **without crossing such a boundary**, that calls a hook or
`createContext` or re-exports a hook, and it re-exports no non-component value of a `"use client"` module (a plain function, constant
or class: a server caller cannot call a client reference, as `nivoIconSource` could not). A component is a PascalCase function, call or
identifier, or any function that returns JSX; the check does not follow a name imported first and exported after, or a namespace
re-export. The finding sits on the entry and names the chain to the module. A name that needs a hook stays in the root barrel, which the
Server Component does not import, or behind a `"use client"` component.

Enforced by: R55 (`use-client-only-at-boundary`, `client-no-server-import`, `server-module-marks-server-only`,
`client-reaches-server`, `server-safe-entry`), R369 (`directive-first`).

## FE-BOUNDARY-3 The client providers are one file under the locale layout

`app/[locale]/providers.tsx` nests, once, the next-intl client provider, the redux provider, the vendor i18n
provider, the theme provider, the grammar root (given the router's `navigate` and `useHref`, FE-I18N-4), the SWR
configuration keyed by the viewer (`viewerCacheKey` and `viewerSwrConfig` of `@starci/next-data`), the toast region and the app-wide side effects (`features/layouts/SideEffectsLayout`, which mounts the `hooks/effects` components); the
locale layout renders it around its children.

Why: one provider stack per app makes the client runtime readable in one file, and keying the SWR cache by the viewer
drops one user's cached data when another signs in, and the one `viewerSwrConfig` lists the polling middleware every read
needs.

```tsx
<NextIntlClientProvider locale={props.locale} messages={props.messages} timeZone={props.timeZone}>
    <ReduxProvider>
        <GrammarProviders>
            <SWRConfig key={viewerCacheKey(viewerId)} value={viewerSwrConfig(READ_DEFAULTS)}>
                {props.children}
                <ToastProvider />
                <SideEffectsLayout />
            </SWRConfig>
        </GrammarProviders>
    </ReduxProvider>
</NextIntlClientProvider>
```

Enforced by: R55 (`use-client-only-at-boundary`); the composition is review only.

## FE-BOUNDARY-4 A cookie the front end writes states its attributes

The session cookie is written by the identity client of `modules/auth` or by the back end; a cookie the front end
writes itself (the locale in `proxy.ts`, a remembered workspace) passes one `as const` options constant of its owning
module that states the attributes of [BE-AUTH-3](../be/api-auth.md), with `secure` read from `modules/config`.

Why: one options constant per cookie keeps its attributes in one reviewable place.

Enforced by: R107 (`response-cookie-attributes`).
