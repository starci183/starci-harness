/**
 * The one door between the lint rules and the HFS slot manifest of the repository being linted.
 *
 * A consuming `eslint.config.mjs` is the one line `export default starciBeConfig({ hfs: loadHfs(import.meta.url) })`.
 * The config lives in the be/ side folder of an app; `loadHfs` finds the app-root `hfs.json` one level up and gives every file
 * linted under that folder the view of the be side (paths relative to be/), with the slot manifest this package ships in
 * `runtime/` (a byte copy of the runtime's `packages/hfs/catalog/slot`, `scripts/hfs/slots.mjs` and `scripts/hfs/view.mjs`, refreshed by
 * `scripts/hfs/sync-runtime.mjs`), and returns an object the factory puts in `settings.starci.hfs`.
 *
 * Every path-scoped rule asks `slotOf` here instead of testing a path with a regular expression: a rule never assumes
 * `/src/modules/` or `/src/tests/`. A rule that needs the manifest and finds no `settings.starci.hfs` stops the lint run
 * with an error naming the fix, because a rule must not guess.
 */
import { dirname } from "node:path"
import { fileURLToPath } from "node:url"
import { declaredHfsView, declaredPackagesHfsView, openHfsView, openPackagesHfsView } from "@starci/hfs/runtime/scripts/hfs/view.mjs"
import type { HfsView } from "./hfs-view.ts"
import type { Context } from "./rule.ts"
import { RUNTIME_ROOT as RUNTIME } from "./runtime-root.ts"

export type {
    HfsAllowsVerdict,
    HfsApp,
    HfsClassification,
    HfsConnection,
    HfsPackageContract,
    HfsPackageDeclaredType,
    HfsParamName,
    HfsRuleParams,
    HfsSlot,
    HfsSpecDouble,
    HfsUnitRole,
    HfsView,
} from "./hfs-view.ts"

/**
 * The HFS view of the side whose `eslint.config.mjs` (in be/) calls this.
 *
 * @param configUrl - `import.meta.url` of the repository's `eslint.config.mjs`.
 * @returns The frozen HFS view (profile, apps, connections, ruleParams, slotOf, tierOf, ownerOf).
 */
/** The view @starci/hfs returns, read through this package's own HfsView type (the runtime object is the same; the types are declared here). */
const asView = (view: unknown): HfsView => view as HfsView

export const loadHfs = (configUrl: string): HfsView => asView(openHfsView({ runtimeRoot: RUNTIME, repoRoot: dirname(fileURLToPath(configUrl)) }))

/**
 * The HFS view of the root workspace packages of an app, judged by the laws of the be side: the managed root `eslint.config.mjs`
 * (`packages/*` of the app root) calls this. Paths are the app's own; a package file is of the tier `package` and its owner is its folder.
 *
 * @param configUrl - `import.meta.url` of the app root's `eslint.config.mjs`.
 * @returns The frozen HFS view (profile be over the paths of the app root).
 */
export const loadPackagesHfs = (configUrl: string): HfsView => asView(openPackagesHfsView({ runtimeRoot: RUNTIME, repoRoot: dirname(fileURLToPath(configUrl)), side: "be" }))

/**
 * The HFS view of the root packages of an in-memory app declaration, for rule tests.
 *
 * @param declaration - An app `hfs.json` object.
 * @param repoRoot - The absolute app root the linted filenames live under.
 * @returns The frozen HFS view.
 */
export const packagesHfsFromDeclaration = (declaration: object, repoRoot: string): HfsView => asView(declaredPackagesHfsView({ runtimeRoot: RUNTIME, declaration, repoRoot, side: "be" }))

/**
 * The HFS view of the be side of an in-memory app declaration, for rule tests: no file is read except the shipped manifest.
 *
 * @param declaration - An app `hfs.json` object.
 * @param repoRoot - The absolute be side folder the linted filenames live under.
 * @returns The frozen HFS view.
 */
export const hfsFromDeclaration = (declaration: object, repoRoot: string): HfsView => asView(declaredHfsView({ runtimeRoot: RUNTIME, declaration, repoRoot, side: "be" }))

/** Whether a settings value is an HFS view (it answers `slotOf`). */
const isHfsView = (value: unknown): value is HfsView =>
    typeof value === "object" && value !== null && "slotOf" in value && typeof value.slotOf === "function"

/** The `settings.starci.hfs` value of a rule context, if any. */
const settingsHfs = (context: Context): unknown => {
    const starci: unknown = context.settings?.["starci"]
    return typeof starci === "object" && starci !== null && "hfs" in starci ? starci.hfs : undefined
}

/**
 * The HFS view a rule runs under; a rule that needs it and gets none refuses to guess.
 *
 * @param context - The ESLint rule context.
 * @returns The HFS view from `settings.starci.hfs`.
 */
export const hfsOf = (context: Context): HfsView => {
    const hfs = settingsHfs(context)
    if (!isHfsView(hfs)) {
        throw new Error(`${context.id ?? "a starci-be rule"} needs settings.starci.hfs: lint through starciBeConfig({ hfs: loadHfs(import.meta.url) })`)
    }
    return hfs
}

/**
 * Whether a file belongs to the test world: the slot `be.tests.world` or one of its sub-slots (`be.tests.world.kit`, the world's
 * inlined helpers). The world and its helpers form one test composition root.
 *
 * @param hfs - The HFS view of the repository.
 * @param file - A file path.
 * @returns True for a file of the test world family.
 */
export const inTestWorld = (hfs: HfsView, file: string): boolean => {
    const slot = hfs.slotOf(file)
    return slot === "be.tests.world" || (typeof slot === "string" && slot.startsWith("be.tests.world."))
}

/**
 * True only for the one composition root a root package declares in its manifest (`"starci": { "runtime": { "name", "file" } }`): the file
 * that builds the process clock and ids its host cannot hand in. Every other file of the package, and every file of a package that declares
 * none, is false.
 *
 * @param hfs - The HFS view of the repository.
 * @param file - A file path.
 * @returns True for the declared composition root of the file's package.
 */
export const isPackageCompositionRoot = (hfs: HfsView, file: string): boolean => {
    if (hfs.tierOf(file) !== "package") return false
    const declared = hfs.packageContract?.(file)?.runtime?.file
    return declared !== undefined && declared === hfs.relative(file)
}
