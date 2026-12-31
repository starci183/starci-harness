/** `be-raw-inject` proves every shipped injection boundary. */
// proves: BE_RAW_INJECT
// proves: BE_RAW_INJECT
import test from "node:test"
import { BE_DECLARATION, TYPED_ROOT, at, ruleTester } from "../../fixtures/typed/tester.ts"
import { appDeclaration } from "../../fixtures/app.ts"
import { hfsFromDeclaration } from "../lib/hfs.ts"
import { injectorShape } from "./injection.ts"
const DECORATORS = at("src/modules/platform/clock/probe.decorators.ts")
const SHAPE = `import { injector, type TypedParameterDecorator } from "@modules/platform/composition"
import type { Clock } from "@modules/platform/clock"
export const CLOCK: unique symbol = Symbol("platform.clock")
/** Injects the Clock port. Parameter type: Clock. */
`

test(`\`be-raw-inject\` accepts valid owner injectors and rejects raw injection`, () => {
      const hfs = hfsFromDeclaration({ ...appDeclaration("be", BE_DECLARATION) }, TYPED_ROOT)
      const tester = ruleTester({ root: TYPED_ROOT, hfs })
      tester.run("injector-shape", injectorShape, {
          valid: [{ filename: DECORATORS, code: `${SHAPE}export const InjectClock = (): TypedParameterDecorator<Clock> => injector<Clock>(CLOCK)` }],
          invalid: [],
      })
  })
