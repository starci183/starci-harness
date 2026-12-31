/**
 * The rules not switched on yet: each still asks a TypeScript program or a second file, and no config gives it one any more. A rule leaves this list
 * the moment it tells what it judges from its own file; the list is empty, and this file gone, before the package is published.
 */
export const OWED: ReadonlySet<string> = new Set([
  "operations-only-in-swr-hooks",
  "client-maps-auth-to-refused",
  "one-outcome-union",
  "use-intl-formatter",
  "no-data-fetch-in-effect",
  "no-version-in-name",
  "no-hand-rolled-polling",
  "single-commit-per-render",
  "no-commit-in-collection-item",
  "base-props-atom",
  "no-grammar-shim",
  "no-public-classname-prop",
  "tier-children",
  "exhaustive-shape-switch",
  "no-swr-default-array",
  "no-app-surface-paint",
  "no-grammar-internal-selector",
  "effect-subscription-needs-cleanup",
  "response-cookie-attributes",
])
