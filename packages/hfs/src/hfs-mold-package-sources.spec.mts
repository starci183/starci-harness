// proves: BE_JOB_SHAPE, FE_ENV_OWNER
// The one reader of the root packages: a run that asks no type builds no program, and a .tsx beside its .ts twin is judged.
import test from "node:test"
import assert from "node:assert/strict"
import path from "node:path"
import { archFixture, writeFiles, ts, type FileMap, type Side } from "./helpers/hfs-arch-fixture.mjs"
import { loadArchitectureConfig, withCanonicalPaths } from "../runtime/scripts/hfs/architecture/config.mjs"
import { moldSources, packageMoldSources } from "../runtime/scripts/hfs/architecture/mold-sources.mjs"

type Context = Parameters<typeof moldSources>[1]

/** Reads every source of the root packages, counting the programs asked of the compiler. */
function read(t: Parameters<typeof archFixture>[0], profile: Side, files: FileMap, packaged: FileMap, ask: (context: Context, config: ReturnType<typeof loadArchitectureConfig>, built: () => number) => void) {
  const side = archFixture(t, { profile, files })
  writeFiles(path.dirname(side), { "package.json": JSON.stringify({ name: "fixture", private: true, workspaces: ["packages/*"] }), "packages/tools/package.json": JSON.stringify({ name: "@fixture/tools" }), ...packaged })
  withCanonicalPaths(() => {
    const config = loadArchitectureConfig(side)
    let built = 0
    const compiler = { ...ts, createProgram: (...args: unknown[]) => { built += 1; return (ts.createProgram as (...all: unknown[]) => unknown)(...args) } }
    ask({ ts: compiler, programs: [] } as unknown as Context, config, () => built)
  })
}

const TWINS = (at: string): FileMap => ({ [`${at}x.ts`]: "export const x = 1\n", [`${at}x.tsx`]: "export const X = () => null\n" })

for (const profile of ["be", "fe"] as const) {
  test(`${profile}: the trees of a root package are read without a program, and a type builds one`, t => {
    const name = profile === "be" ? "total.service.ts" : "view.tsx"
    read(t, profile, {}, { [`packages/tools/src/${name}`]: "export const total: number = 1\n" }, (context, config, built) => {
      const sources = packageMoldSources(config, context)
      assert.deepEqual(sources.map(source => source.rel), [`../packages/tools/src/${name}`])
      assert.match(sources[0]!.text, /total/u)
      assert.equal(sources[0]!.sourceFile.statements.length, 1)
      assert.equal(built(), 0)
      const tree = sources[0]!.sourceFile
      assert.equal(sources[0]!.program.getSourceFile(tree.fileName), tree)
      assert.equal(built(), 1)
    })
  })
}

test("fe: a .tsx beside its .ts twin is judged, in the side and in a root package", t => {
  read(t, "fe", TWINS("apps/web/src/"), TWINS("packages/tools/src/"), (context, config) => {
    assert.deepEqual(moldSources(config, context).map(source => source.rel).filter(rel => rel.startsWith("apps/web/src/x")), ["apps/web/src/x.ts", "apps/web/src/x.tsx"])
    // The front-end lint of a root package covers its .tsx files.
    assert.deepEqual(packageMoldSources(config, context).map(source => source.rel), ["../packages/tools/src/x.tsx"])
  })
})

test("be: a .js beside its .ts twin is judged; the back-end lint reads no .tsx", t => {
  const files = (at: string): FileMap => ({ ...TWINS(at), [`${at}x.js`]: "module.exports = 1\n" })
  read(t, "be", files("src/features/a/"), files("packages/tools/src/"), (context, config) => {
    assert.deepEqual(moldSources(config, context).map(source => source.rel).filter(rel => rel.startsWith("src/features/a/")), ["src/features/a/x.js", "src/features/a/x.ts"])
    assert.deepEqual(packageMoldSources(config, context).map(source => source.rel), ["../packages/tools/src/x.js", "../packages/tools/src/x.ts"])
  })
})
