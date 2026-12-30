/**
 * Performance & scoping guarantees for `feParserOptions` and workspace-scoped `projectGraph`.
 *
 * Ensures type-aware linting caches tsconfig globs (`cacheLifetime: { glob: "Infinity" }`) and that
 * `projectGraph` scopes its TypeScript program build to the linted app (`apps/<app>`) without
 * dropping any law — including `FE_CROSS_APP_DUPLICATE` across sibling apps.
 */
import assert from "node:assert/strict"
import { createRequire } from "node:module"
import test from "node:test"
import { projectFixture } from "../../../../eslint-canon-be/fixtures/project/tester.ts"
import { appScopeOf, projectGraph, resetProjectGraphs } from "#runtime/scripts/hfs/project-graph.mjs"
import { feParserOptions } from "../../lib/parser-options.ts"
import { RUNTIME_ROOT } from "../../lib/package-root.ts"

const ts: object = createRequire(import.meta.url)("typescript")
const TWO_APPS = [{ name: "web", kind: "next" }, { name: "admin", kind: "next" }] as const

test("appScopeOf extracts the app workspace prefix for app files and returns undefined for packages", () => {
  assert.equal(appScopeOf("apps/landing/src/app/robots.ts"), "apps/landing")
  assert.equal(appScopeOf("apps/web/src/features/home/index.tsx"), "apps/web")
  assert.equal(appScopeOf("packages/app-ui/src/index.ts"), undefined)
  assert.equal(appScopeOf("tsconfig.json"), undefined)
})

test("feParserOptions enables projectService with infinite glob cache lifetime and JSX", () => {
  const opts = feParserOptions("/repo/fe")
  assert.equal(opts["projectService"], true)
  assert.equal(opts["tsconfigRootDir"], "/repo/fe")
  assert.deepEqual(opts["cacheLifetime"], { glob: "Infinity" })
  assert.deepEqual(opts["ecmaFeatures"], { jsx: true })
})

test("scoped projectGraph builds only the linted app's TypeScript project, caches per scope, and still catches FE_CROSS_APP_DUPLICATE", (t) => {
  const duplicate = "export const sharedHelper = (value: number): number => value * 2 + 1\n"
  const appTsconfig = JSON.stringify({
    extends: "../../tsconfig.json",
    include: ["src/**/*.ts", "src/**/*.tsx"],
    exclude: ["node_modules"],
  })
  const fixture = projectFixture({
    profile: "fe",
    apps: [...TWO_APPS],
    files: {
      "apps/web/tsconfig.json": appTsconfig,
      "apps/admin/tsconfig.json": appTsconfig,
      "apps/web/src/lib/dup.ts": duplicate,
      "apps/admin/src/lib/dup.ts": duplicate,
      "apps/admin/src/lib/admin-only.ts": "export const adminOnly = 42\n",
    },
  })
  t.after(() => {
    resetProjectGraphs()
    fixture.cleanup()
  })

  resetProjectGraphs()
  const scopedWeb = projectGraph({ repoRoot: fixture.root, runtimeRoot: RUNTIME_ROOT, injectedTypeScript: ts, scope: "apps/web" })
  const scopedWebAgain = projectGraph({ repoRoot: fixture.root, runtimeRoot: RUNTIME_ROOT, injectedTypeScript: ts, scope: "apps/web" })
  assert.equal(scopedWebAgain, scopedWeb, "repeated calls for the same (repoRoot, scope) reuse the cached graph")

  const whole = projectGraph({ repoRoot: fixture.root, runtimeRoot: RUNTIME_ROOT, injectedTypeScript: ts })
  assert.ok(scopedWeb.files < whole.files, `scoped build (${scopedWeb.files} files) compiles fewer files than whole-repo build (${whole.files} files)`)

  // Every finding in the scoped graph belongs to apps/web, never apps/admin
  for (const file of scopedWeb.byFile.keys()) {
    assert.ok(file.startsWith("apps/web/"), `unexpected sibling-app file in scoped graph: ${file}`)
  }

  // FE_CROSS_APP_DUPLICATE is still detected on apps/web/src/lib/dup.ts despite scoping to apps/web
  const dupFindings = scopedWeb.byFile.get("apps/web/src/lib/dup.ts") ?? []
  assert.ok(
    dupFindings.some((finding: { ruleId?: string }) => finding.ruleId === "FE_CROSS_APP_DUPLICATE"),
    `expected FE_CROSS_APP_DUPLICATE on apps/web/src/lib/dup.ts, got: ${JSON.stringify(dupFindings)}`,
  )
})
