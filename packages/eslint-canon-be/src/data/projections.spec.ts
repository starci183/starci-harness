/**
 * Twin tests for the projection laws (`be-projection-write-owner` `BE_PROJECTION_WRITE_OWNER`, `be-projection-shape` `BE_PROJECTION_SHAPE`).
 *
 *   node --test src/data/projections.spec.ts
 *
 * The fixture project declares the user-score projection (`projections/user-score`) with its entity and class; a case's path decides its
 * slot, tier and kind.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { at, BE_DECLARATION, typedTester } from "../../fixtures/typed/tester.ts"
import { projectionShape, rules } from "./projections.ts"

const tester = typedTester({ declaration: { ...BE_DECLARATION, patterns: ["projection", "event-bus", "fenced-job"] } })

const PROJECTION = at("src/modules/projections/user-score/scratch.projection.ts")
const PROJECTION_INDEX = at("src/modules/projections/scratch/index.ts")
const API_HANDLER = at("src/features/api/checkout/application/show-score.handler.ts")
const REACTOR = at("src/features/reactors/stock/stock.consumer.ts")
const JOB = at("src/features/jobs/send/send.processor.ts")

test("every rule this law declares is exported under its published name", () => {
    for (const [name, rule] of Object.entries(rules)) assert.ok(rule && rule.meta && rule.create, `${name} is not a rule`)
})

const PROJECTION_HEAD = `import { UserScoreProjectionEntity } from "./user-score.projection-entity"\n`

test("projection-shape: recompute and get only, the entity stays inside, and the api never recomputes", () => {
    assert.doesNotThrow(() => {
        tester.run("projection-shape", projectionShape, {
            valid: [
                { filename: PROJECTION, code: `${PROJECTION_HEAD}export class UserScoreProjection {\n async recomputeUserScore(): Promise<void> {}\n async getUserScore(): Promise<number> { return 0 }\n private tidy(): void { void UserScoreProjectionEntity }\n}` },
                { filename: PROJECTION, code: `export class UserScoreProjection { constructor(private readonly n: number) {}\n async recompute(): Promise<void> {}\n async get(): Promise<number> { return this.n } }` },
                { filename: PROJECTION_INDEX, code: `export { UserScoreProjection } from "./user-score.projection"` },
                { filename: API_HANDLER, code: `import type { UserScoreProjection } from "@modules/projections/user-score"\nexport const show = (projection: UserScoreProjection) => projection.getUserScore("a")` },
                { filename: REACTOR, code: `import type { UserScoreProjection } from "@modules/projections/user-score"\nexport const react = (projection: UserScoreProjection) => projection.recomputeUserScore("a", 1)` },
                { filename: JOB, code: `import type { UserScoreProjection } from "@modules/projections/user-score"\nexport const rebuild = (projection: UserScoreProjection) => projection.recomputeUserScore("a", 1)` },
            ],
            invalid: [
                { filename: API_HANDLER, code: `import type { UserScoreProjection } from "@modules/projections/user-score"\nexport const show = (projection: UserScoreProjection) => projection.recomputeUserScore("a", 1)`, errors: [{ messageId: "apiRecompute" }] },
            ],
        })
    })
})
