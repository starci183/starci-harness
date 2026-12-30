# Next conventions and the one locale pattern

Law module: `next-conventions.mjs`. Catalogue: FE_NEXT_CONVENTIONS, `fe-i18n-literal` (html lang), `fe-i18n-placement` (i18n placement, single-file half).

One locale pattern everywhere: `next-intl`, a `[locale]` segment, default `vi`, `localePrefix: "as-needed"`, and `proxy.ts` (Next 16) instead of `middleware.ts`.

Every rule below is an error in `starciFeConfig`, but `no-second-i18n-stack`, on in `starciPlainSourceConfig` alone (in an app HFS judges it); none can be switched off or suppressed inline.

## `starci-fe/no-second-i18n-stack`

`next-intl` is the only i18n library.

**Invalid** (`any file`)

```ts
import { useTranslation } from "react-i18next"
```

**Valid** (`any file`)

```ts
import { useTranslations } from "next-intl"
```

**Finding code:** `FE_I18N_PLACEMENT`

**Why:** `<file>` imports a second i18n library. The app uses only `next-intl` through `modules/i18n`.

**Fix:** Switch to `next-intl`; remove the other library.

## `starci-fe/html-lang-from-locale`

`<html lang>` is taken from the `[locale]` segment, never a literal.

**Invalid** (`src/app/[locale]/layout.tsx`)

```ts
<html lang="en">
```

**Valid** (`src/app/[locale]/layout.tsx`)

```ts
<html lang={locale}>
```

**Finding code:** `FE_I18N_LITERAL`

**Why:** `<html lang>` in `<file>` is hardcoded. The `lang` attribute must come from the `[locale]` segment.

**Fix:** Use `lang={locale}` from the parameters of the `[locale]` layout.

## `starci-fe/no-null-suspense-fallback`

`<Suspense>` has a fallback that renders something; `fallback={null}` is forbidden (catalogue `fe-error-boundary-missing`, sub-check `FE_SUSPENSE_NULL_FALLBACK`).

**Invalid** (`src/components/blocks/Feed/component.tsx`)

```tsx
<Suspense fallback={null}><Feed /></Suspense>
```

**Valid** (`src/components/blocks/Feed/component.tsx`)

```tsx
<Suspense fallback={<FeedSkeleton />}><Feed /></Suspense>
```

**Finding code:** `FE_SUSPENSE_NULL_FALLBACK`

**Why:** `<Suspense>` in `<file>` has an empty `fallback`: the user sees a blank space instead of a loading state.

**Fix:** Pass the skeleton (loading state) of exactly what is loading as the `fallback`.

## `starci-fe/no-native-anchor`

An internal link is `Link` from `modules/routes`; an external `_blank` link carries `rel` (catalogue `fe-i18n-placement`, sub-check `FE_I18N_NAVIGATION`).

**Invalid** (`src/components/blocks/Feed/component.tsx`)

```tsx
<a href="/projects">{t("projects")}</a>
```

**Valid** (`src/components/blocks/Feed/component.tsx`)

```tsx
<Link href={routes.projects()}>{t("projects")}</Link>
```

**Finding code:** `FE_I18N_NAVIGATION`

**Why:** `<a>` in `<file>` points at an internal route (reloads the whole page, loses the locale, loses prefetch) or opens a new tab without `rel`.

**Fix:** Use `Link` from `modules/routes` with an href built by `modules/routes`; for `_blank` links add `rel="noopener noreferrer"`.

## `starci-fe/no-hardcoded-route`

A route path is built by `modules/routes`, never written as a literal at a link or a navigation call (catalogue `fe-owner-reachable`, sub-check `FE_ROUTE_HARDCODED`).

**Invalid** (`src/components/blocks/Feed/component.tsx`)

```tsx
router.push("/agentos/workspaces/new")
```

**Valid** (`src/components/blocks/Feed/component.tsx`)

```tsx
router.push(routes.newWorkspace())
```

**Finding code:** `FE_ROUTE_HARDCODED`

**Why:** `<file>` writes a route path directly at the call site; when the route moves, the copy points at a 404.

**Fix:** Build the href with a function from `modules/routes` and use that same function everywhere.
