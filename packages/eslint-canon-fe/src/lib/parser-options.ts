/**
 * Shared TypeScript parser options for front-end flat configs.
 *
 * Uses `@typescript-eslint/parser`'s `projectService` so every file resolves its nearest per-app or
 * per-package `tsconfig.json`, with `cacheLifetime: { glob: "Infinity" }` so tsconfig glob lookups
 * are cached for the full lint process instead of re-walking the monorepo every 30 seconds.
 */
import type { Linter } from "eslint"

/**
 * Type-aware parser options rooted at `tsconfigRootDir`.
 *
 * @param tsconfigRootDir - The side or package directory holding the workspace `tsconfig.json` files.
 * @returns Parser options for `@typescript-eslint/parser`.
 */
export const feParserOptions = (tsconfigRootDir: string): Linter.ParserOptions => ({
  projectService: true,
  tsconfigRootDir,
  cacheLifetime: { glob: "Infinity" },
  ecmaFeatures: { jsx: true },
})
