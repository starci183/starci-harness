/**
 * The rules not switched on yet: each still asks a TypeScript program or a second file, and no config gives it one any more. A rule leaves this list
 * the moment it tells what it judges from its own file; the list is empty, and this file gone, before the package is published.
 */
export const OWED: ReadonlySet<string> = new Set([
  "no-component-reach",
  "page-breadcrumbs",
])
