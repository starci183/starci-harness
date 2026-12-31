/**
 * Twin tests for the naming rules.
 *
 *   node --test src/code/naming.spec.ts
 *
 * The cases that matter here are the NEGATIVE ones. Both rules are narrow on purpose, and a rule
 * that widens quietly is worse than one that misses: the day `handlerOnPrefix` starts firing on a
 * local that merely describes an action, every author learns that the rule is noise and stops
 * reading what it says.
 */
import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { at, slotTester } from "../../fixtures/typed/tester.ts"
import { handlerOnPrefix, noDirectConstAlias, noVersionInName, preferArrowExport, rules } from "./naming.ts"

const tester = slotTester()

test("every rule this law declares is exported under its published name", () => {
  for (const [name, rule] of Object.entries(rules)) {
    assert.ok(rule && rule.meta && rule.create, `${name} is not a rule`)
  }
})

test("contexts/code/be.md: a module-level function declaration goes back to an arrow const", () => {
  assert.doesNotThrow(() => tester.run("prefer-arrow-export", preferArrowExport, {
    valid: [
      "export const E = () => null",
      "const format = (v) => `${v}`",
      // nested declarations are not module-level, and hoisting inside one scope is not the failure
      "export const E = () => { function inner() { return 1 } return inner() }",
      // genuine TS/JS exceptions: (a) generator functions
      "function* ids() { yield 1 }",
      "export function* ids() { yield 1 }",
      "export async function* stream() { yield 1 }",
      "export default function* defaultGen() { yield 1 }",
      // genuine TS/JS exceptions: (b) overload signatures and their matching implementation
      "function parse(v: string): string; function parse(v: number): number; function parse(v: string | number) { return v }",
      "export function parse(v: string): string; export function parse(v: number): number; export function parse(v: string | number) { return v }",
      "export default function parse(v: string): string; export default function parse(v: number): number; export default function parse(v: string | number) { return v }",
      // genuine TS/JS exceptions: (c) asserts return type predicates
      "function assertNonEmpty(v: string): asserts v is string { if (!v) throw new Error('empty') }",
      "export function assertDefined<T>(v: T | undefined): asserts v is T { if (v === undefined) throw new Error('undef') }",
    ],
    invalid: [
      { code: "export function E() { return null }", errors: [{ messageId: "fn" }] },
      { code: "function format(v) { return v }", errors: [{ messageId: "fn" }] },
      { code: "export default function Route() { return null }", errors: [{ messageId: "fn" }] },
      { code: "async function load() { return 1 }", errors: [{ messageId: "fn" }] },
      { code: "export async function load() { return 1 }", errors: [{ messageId: "fn" }] },
      { code: "export default async function load() { return 1 }", errors: [{ messageId: "fn" }] },
      // a regular type predicate (non-asserts) can be an arrow function
      { code: "export function isString(v: unknown): v is string { return typeof v === 'string' }", errors: [{ messageId: "fn" }] },
      // an unrelated overload signature does not exempt a different function name
      { code: "export function other(v: string): string; export function other(v: string) { return v }\nexport function plain() { return 1 }", errors: [{ messageId: "fn" }] },
    ],
  }))
})

test("contexts/code/fe.md: a handler is named for the slot it will be passed into", () => {
  assert.doesNotThrow(() => tester.run("handler-on-prefix", handlerOnPrefix, {
    valid: [
      "const onClaim = () => claim()",
      "const E = () => <Button on={{ press: onClaim }} />",
      // not a handler: a value, and `on` would be a lie
      "const claimLabel = build()",
      // the prefix alone is not enough - `handled` is a word, not the `handleX` pattern
      "const handled = true",
      "const handler = build()",
    ],
    invalid: [
      { code: "const handleClaim = () => claim()", errors: [{ messageId: "handle" }] },
      { code: "const E = () => <Button handlePress={x} />", errors: [{ messageId: "handle" }] },
      {
        code: "type P = { readonly handleSubmit?: () => void }",
        errors: [{ messageId: "handle" }],
      },
    ],
  }))
})

test("machine-only: a const introduces a value instead of renaming one identifier", () => {
  const PAGE = at("apps/web/src/app/[locale]/(app)/subscriptions/checkout/page.tsx")
  const LAYOUT = at("apps/web/src/app/[locale]/layout.tsx")
  const ROUTE_HELPER = at("apps/web/src/app/[locale]/(app)/helper.ts")
  const COMPONENT = at("apps/web/src/components/leaves/Thing/index.tsx")
  assert.doesNotThrow(() => slotTester().run("no-direct-const-alias", noDirectConstAlias, {
    valid: [
      "const Apollo = createApolloClient()",
      "const Apollo = clients.ApolloClient",
      "const Apollo = await ApolloClient",
      "const { ApolloClient: Apollo } = clients",
      "let Apollo = ApolloClient",
      // Next reserves these names in a route segment file: the alias IS the contract (live example: a subscriptions/checkout/page.tsx).
      { filename: PAGE, code: "export const generateMetadata = subscriptionCheckoutMetadata" },
      { filename: PAGE, code: "export const dynamic = forceDynamic" },
      { filename: LAYOUT, code: "export const viewport = appViewport" },
      { filename: at("apps/web/src/app/[locale]/(app)/x/route.ts"), code: "export const dynamic = forceDynamic" },
      { filename: at("apps/web/src/app/global-error.tsx"), code: "export const metadata = shared" },
    ],
    invalid: [
      {
        code: "const StarCiApolloClient = ApolloClient",
        errors: [{ messageId: "alias", data: { alias: "StarCiApolloClient", original: "ApolloClient" } }],
      },
      {
        code: "const localValue: typeof sourceValue = sourceValue",
        errors: [{ messageId: "alias", data: { alias: "localValue", original: "sourceValue" } }],
      },
      {
        code: "const first = source, second = source",
        errors: [{ messageId: "alias" }, { messageId: "alias" }],
      },
      // A non-reserved alias in a route file still fires.
      { filename: PAGE, code: "export const title = pageTitle", errors: [{ messageId: "alias" }] },
      // A reserved name that is not exported from a segment file is an ordinary alias.
      { filename: PAGE, code: "const metadata = shared", errors: [{ messageId: "alias" }] },
      // A reserved name outside a route segment file still fires (a helper under app/, a component).
      { filename: ROUTE_HELPER, code: "export const generateMetadata = build", errors: [{ messageId: "alias" }] },
      { filename: COMPONENT, code: "export const metadata = shared", errors: [{ messageId: "alias" }] },
      // a file named like a segment file outside slot fe.route is an ordinary file
      { filename: at("apps/web/src/modules/routes/page.ts"), code: "export const metadata = shared", errors: [{ messageId: "alias" }] },
    ],
  }))
})

test("a version does not go in a name, a file or a key the app declares", () => {
  assert.doesNotThrow(() => tester.run("no-version-in-name", noVersionInName, {
    valid: [
      "export const Card = () => null",
      "export const SITE_KEY_URL = 'https://www.google.com/recaptcha/api/v3'",
      { filename: at("apps/web/src/components/ip-v4.ts"), code: "export const isIpv4 = 1" },
    ],
    invalid: [
      { code: "export const CardV2 = () => null", errors: [{ messageId: "versioned" }] },
      { code: "export const STORAGE_KEY = 'theme-v2'", errors: [{ messageId: "versioned" }] },
      { code: "export const E = () => <img src='customers-v2.png' />", filename: at("apps/web/src/components/E.tsx"), errors: [{ messageId: "versioned" }] },
      { filename: at("apps/web/src/app/home-v2/page.tsx"), code: "export default () => null", errors: [{ messageId: "versioned" }] },
    ],
  }))
})

test("a vendor the app declares by its mark keeps its own version; a name of the app's own does not", (context) => {
  const app = mkdtempSync(join(tmpdir(), "vendor-marks-"))
  context.after(() => rmSync(app, { recursive: true, force: true }))
  writeFileSync(join(app, "hfs.json"), "{}")
  mkdirSync(join(app, "statics", "vendors"), { recursive: true })
  writeFileSync(join(app, "statics", "vendors", "sepay.svg"), "<svg/>")
  const file = (name: string): string => join(app, "be", "src", name)
  assert.doesNotThrow(() => {
    tester.run("no-version-in-name", noVersionInName, {
      valid: [{ filename: file("sepay-v2-account.policy.ts"), code: "export const sepayV2Account = { key: 'sepay.v2' }" }],
      invalid: [
        { filename: file("billing-v2.policy.ts"), code: "export const billing = 1", errors: [{ messageId: "versioned" }] },
        { filename: file("sepay-v2-account.policy.ts"), code: "export const billingV2 = 1", errors: [{ messageId: "versioned" }] },
      ],
    })
  })
})
