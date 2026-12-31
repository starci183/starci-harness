/**
 * The back-end plugin: every law's rules, gathered once.
 *
 * A consuming repository imports THIS and nothing below it. Registering rules one by one in the
 * target's own plugin file is how the two lists drift: a law gains a rule here, nobody adds it there,
 * and the rule ships as a document. That is not hypothetical for this axis - the back end kept a
 * hand-written plugin whose names had already diverged from canon's, so `no-nest-logger` and
 * `no-framework-logger` were one law wearing two names and no build could say which had fired.
 *
 * The target's `eslint.config.mjs` stays the authority on what is switched on, at what level and
 * over which globs. That is a different question from what EXISTS, and this file answers only the
 * second.
 *
 * WHAT THIS FILE REFUSES TO DO. It does not rename anything. A rule's published name is part of the
 * law that declares it, because that name is what appears in a build log, in a disable comment and in
 * every conversation about the failure. Aliasing one here to match a target's older spelling would
 * leave two names for one rule and no way to tell which a message came from.
 */
import { extEslintConfigs } from "@starci/hfs/runtime/scripts/lib/project-ext.mjs"
import { buildBeConfig, buildBePackagesConfig } from "./lib/config.ts"
import { recommended as authPassportRecommended, rules as authPassportRules } from "./auth/auth-passport.ts"
import { recommended as eventBusShapeRecommended, rules as eventBusShapeRules } from "./background/event-bus-shape.ts"
import { recommended as ambientIdRecommended, rules as ambientIdRules } from "./code/ambient-id.ts"
import { recommended as appCompositionRecommended, rules as appCompositionRules } from "./architecture/app-composition.ts"
import { recommended as buildersRecommended, rules as buildersRules } from "./testing/builders.ts"
import { recommended as commentsRecommended, rules as commentsRules } from "./code/comments.ts"
import { recommended as noRawSqlRecommended, rules as noRawSqlRules } from "./data/no-raw-sql.ts"
import { recommended as querySafetyRecommended, rules as querySafetyRules } from "./data/query-safety.ts"
import { recommended as dataAccessRecommended, rules as dataAccessRules } from "./data/data-access.ts"
import { recommended as defaultDenyRecommended, rules as defaultDenyRules } from "./auth/default-deny.ts"
import { recommended as queueWorkerRecommended, rules as queueWorkerRules } from "./background/queue-worker.ts"
import { recommended as e2eFlowRecommended, rules as e2eFlowRules } from "./testing/e2e-flow.ts"
import { recommended as boundarySchemaRecommended, rules as boundarySchemaRules } from "./api/boundary-schema.ts"
import { recommended as namingRecommended, rules as namingRules } from "./code/naming.ts"
import { recommended as cliRecommended, rules as cliRules } from "./code/cli.ts"
import { recommended as emptyOptionsRecommended, rules as emptyOptionsRules } from "./architecture/empty-options.ts"
import { recommended as specNoSkipRecommended, rules as specNoSkipRules } from "./testing/spec-no-skip.ts"
import { recommended as specQualityRecommended, rules as specQualityRules } from "./testing/spec-quality.ts"
import { recommended as explicitSurfaceRecommended, rules as explicitSurfaceRules } from "./code/explicit-surface.ts"
import { recommended as suppressionRecommended, rules as suppressionRules } from "./code/suppression.ts"
import { recommended as temporalRecommended, rules as temporalRules } from "./code/temporal.ts"
import { recommended as testingRecommended, rules as testingRules } from "./testing/testing.ts"
import { recommended as testWorldRecommended, rules as testWorldRules } from "./testing/test-world.ts"
import { recommended as typeSafetyRecommended, rules as typeSafetyRules } from "./code/type-safety.ts"
import { recommended as unitSpecRecommended, rules as unitSpecRules } from "./testing/unit-spec.ts"
import { recommended as featureLogicRoleRecommended, rules as featureLogicRoleRules } from "./architecture/feature-logic-role.ts"
import type { TSESLint } from "@typescript-eslint/utils"
import type { CanonPlugin } from "./lib/config.ts"
import type { HfsView } from "./lib/hfs.ts"
import type { Recommended, RuleEntry, RuleModule, Rules } from "./lib/rule.ts"
import { recommended as functionBudgetRecommended, rules as functionBudgetRules } from "./code/function-budget.ts"
import { recommended as edgeHardeningRecommended, rules as edgeHardeningRules } from "./api/edge-hardening.ts"

/** One law's contribution: its name, its rules and the levels it asks for. */
interface Contribution {
    law: string
    rules: Rules
    recommended: Recommended
}

/** One (law, rule name) pair as a law declares it. */
interface RuleDeclaration {
    law: string
    name: string
}

/** Each law's contribution, kept separate so a duplicate name is detectable rather than silent. */
const CONTRIBUTIONS: Contribution[] = [
    { law: "auth-passport", rules: authPassportRules, recommended: authPassportRecommended },
    { law: "event-bus-shape", rules: eventBusShapeRules, recommended: eventBusShapeRecommended },
    { law: "ambient-id", rules: ambientIdRules, recommended: ambientIdRecommended },
    { law: "app-composition", rules: appCompositionRules, recommended: appCompositionRecommended },
    { law: "builders", rules: buildersRules, recommended: buildersRecommended },
    { law: "cli", rules: cliRules, recommended: cliRecommended },
    { law: "comments", rules: commentsRules, recommended: commentsRecommended },
    { law: "no-raw-sql", rules: noRawSqlRules, recommended: noRawSqlRecommended },
    { law: "query-safety", rules: querySafetyRules, recommended: querySafetyRecommended },
    { law: "data-access", rules: dataAccessRules, recommended: dataAccessRecommended },
    { law: "default-deny", rules: defaultDenyRules, recommended: defaultDenyRecommended },
    { law: "queue-worker", rules: queueWorkerRules, recommended: queueWorkerRecommended },
    { law: "e2e-flow", rules: e2eFlowRules, recommended: e2eFlowRecommended },
    { law: "boundary-schema", rules: boundarySchemaRules, recommended: boundarySchemaRecommended },
    { law: "naming", rules: namingRules, recommended: namingRecommended },
    { law: "empty-options", rules: emptyOptionsRules, recommended: emptyOptionsRecommended },
    { law: "spec-no-skip", rules: specNoSkipRules, recommended: specNoSkipRecommended },
    { law: "spec-quality", rules: specQualityRules, recommended: specQualityRecommended },
    { law: "explicit-surface", rules: explicitSurfaceRules, recommended: explicitSurfaceRecommended },
    { law: "suppression", rules: suppressionRules, recommended: suppressionRecommended },
    { law: "temporal", rules: temporalRules, recommended: temporalRecommended },
    { law: "testing", rules: testingRules, recommended: testingRecommended },
    { law: "test-world", rules: testWorldRules, recommended: testWorldRecommended },
    { law: "type-safety", rules: typeSafetyRules, recommended: typeSafetyRecommended },
    { law: "unit-spec", rules: unitSpecRules, recommended: unitSpecRecommended },
    { law: "feature-logic-role", rules: featureLogicRoleRules, recommended: featureLogicRoleRecommended },
    { law: "function-budget", rules: functionBudgetRules, recommended: functionBudgetRecommended },
    { law: "edge-hardening", rules: edgeHardeningRules, recommended: edgeHardeningRecommended },
]

/** Every gathered law. */
export const lawOwners: string[] = CONTRIBUTIONS.map((entry) => entry.law)

/**
 * Every (law, rule name) pair as DECLARED, before any collapsing.
 *
 * This exists because `ruleOwners` and `rules` below are both built with `Object.fromEntries`, which
 * silently keeps the last writer when two laws declare one name. A test that walks either of them
 * therefore cannot see a collision: the duplicate is already gone by the time it looks, so every
 * name appears exactly once BY CONSTRUCTION and the check passes forever while being blind.
 *
 * That is exactly what happened - three back-end rules were declared by two laws each, one copy was
 * discarded on import, and the guard reported green the whole time. A gate that cannot fail is
 * indistinguishable from no gate, so the raw declarations are published here and the guard walks
 * these instead.
 */
export const ruleDeclarations: RuleDeclaration[] = CONTRIBUTIONS.flatMap((entry) =>
  Object.keys(entry.rules).map((name) => ({ law: entry.law, name })),
)

/**
 * Which law declares each rule.
 *
 * Exported because a failing rule is a question about a LAW, and the shortest path from a build log
 * to the document that explains it is this map. It answers "who owns this name" for a name that
 * SHIPPED; proving no two laws claim one name is `ruleDeclarations`' job, not this map's.
 */
export const ruleOwners: Record<string, string> = Object.fromEntries(
    CONTRIBUTIONS.flatMap((entry) => Object.keys(entry.rules).map((name) => [name, entry.law])),
)

/** Every rule this canon publishes, keyed by its published name. */
export const rules: Record<string, RuleModule> = Object.fromEntries(
    CONTRIBUTIONS.flatMap((entry) => Object.entries(entry.rules)),
)

/**
 * The levels this canon asks for: every rule at `error` but the style rules of lib/config.ts `STYLE`, which ship at
 * `warn`. There is no burn-down level; a bug or architecture rule with debt is fixed in the repositories before it ships, never published weaker.
 */
export const recommended: Record<string, RuleEntry> = Object.fromEntries(
    CONTRIBUTIONS.flatMap((entry) => Object.entries(entry.recommended)),
)

/** The plugin object, shaped the way a flat config expects it. */
const plugin: CanonPlugin = {
    meta: { name: "eslint-plugin-starci-be" },
    rules,
}

export default plugin

/**
 * The whole flat config of a back end: `export default starciBeConfig({ hfs: loadHfs(import.meta.url) })`.
 *
 * @param input - The HFS view of the repository.
 * @returns The flat config.
 */
export const starciBeConfig = ({ hfs }: { hfs?: HfsView | null | undefined }): TSESLint.FlatConfig.ConfigArray => [
    ...buildBeConfig({ hfs, plugin, recommended: recommended }),
    ...withExtRules(hfs, "be"),
]

/**
 * The lint rules of the project's extension (ext/manifest.json and ext/lint/, contexts/work/lane.md) for one scope: the one sanctioned way a
 * project adds a lint law, loaded by this factory so no tool config of the app defines a rule. A refused extension throws (HFS_EXT_INVALID): a lint run never guesses.
 *
 * @param hfs - The HFS view the config was built for (its repoRoot is the folder of the eslint.config.mjs).
 * @param side - The scope: the be side, or the root packages.
 * @returns The extension's blocks, none when the app has no ext/ folder or no lint rule of it reaches the scope.
 */
const withExtRules = (hfs: HfsView | null | undefined, side: "be" | "packages"): TSESLint.FlatConfig.ConfigArray =>
    hfs === null || hfs === undefined ? [] : (extEslintConfigs(hfs.repoRoot, side) as unknown as TSESLint.FlatConfig.ConfigArray)

/**
 * The flat config of the root workspace packages of an app (`packages/<pkg>/src/**` minus the front-end subpaths), for the managed root
 * `eslint.config.mjs`: `starciBePackagesConfig({ hfs: loadPackagesHfs(import.meta.url) })`. The same rules as `starciBeConfig`,
 * over the package view.
 *
 * @param input - The package view of the app root.
 * @returns The flat config.
 */
export const starciBePackagesConfig = ({ hfs }: { hfs?: HfsView | null | undefined }): TSESLint.FlatConfig.ConfigArray => [
    ...buildBePackagesConfig({ hfs, plugin, recommended: recommended }),
    ...withExtRules(hfs, "packages"),
]

export { linterOptions } from "./lib/config.ts"
export { loadHfs, loadPackagesHfs } from "./lib/hfs.ts"
