# Environment owner

Law module: `env-owner.mjs`. Catalogue: `fe-env-owner` FE_ENV_OWNER.

The environment is read in `modules/config` alone, and nothing there has a literal default that stands in for a real deployment value. A missing production variable must fail when the config module loads, not point production at a developer's machine.

Every rule below is an error in `starciFeConfig`; none can be switched off or suppressed inline.

## `starci-fe/no-hardcoded-endpoint-fallback`

No URL literal as a fallback, and no literal default for an address or secret variable.

**Invalid** (`src/modules/config/env.ts`)

```ts
const url = process.env.API_URL ?? "http://localhost:3068"
```

**Valid** (`src/modules/config/env.ts`)

```ts
const url = process.env.API_URL
```

**Finding code:** `FE_ENV_OWNER`

**Why:** `<file>` has a hard fallback value for an address or secret (`?? "http://localhost…"`). A missing variable in production must throw when the configuration loads, never silently point at a dev machine.

**Fix:** Remove the fallback; let `modules/config` throw when a variable is missing in production.
