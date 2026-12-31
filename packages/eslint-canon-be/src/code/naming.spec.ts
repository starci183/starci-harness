/**
 * Twin tests for the naming rules.
 *
 *   node --test src/code/naming.spec.ts
 *
 * `no-version-in-name` is the one with room to be wrong: a vendor's own path, model or SDK name
 * carries a version the app cannot rename, and the valid cases below are what pins that down.
 * What counts as a version is judged case by case in src/lib/version-name.spec.ts.
 */
import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import tsParser from "@typescript-eslint/parser"
import { noDefaultExport, noVersionInName, preferArrowExport, rules } from "./naming.ts"
import { at, fixtureHfs } from "../../fixtures/typed/tester.ts"
import { canonRuleTester } from "../../fixtures/rule-tester.ts"

const tester = canonRuleTester({
  languageOptions: {
    parser: tsParser,
    ecmaVersion: 2022,
    sourceType: "module",
  },
})

test("every rule this law declares is exported under its published name", () => {
  for (const [name, rule] of Object.entries(rules)) {
    assert.ok(rule && rule.meta && rule.create, `${name} is not a rule`)
  }
})

test("contexts/code/be.md: a version does not go in a name, a file or a key the app declares", () => {
  assert.doesNotThrow(() => {
      tester.run("no-version-in-name", noVersionInName, {
        valid: [
          "class ContentParserService { async hasVerifiedMarker() { return true } }",
          "export interface ContentLookupParams { relativePath: string }",
          "export class VerifiedMarkerService {}",
          // a vendor's own names and paths
          "const model = 'claude-sonnet-5'; export const MODELS = { model: 'deepseek-v4-pro' }",
          "export const TOKEN_PATH = '/identity/oauth2/v3/token'",
          "call('POST', '/v3/clusters'); route('GET', '/drive/v3/files')",
          "export const EVENTS_URL = 'https://api.vendor.com/v2/events'",
          "export { ListThingsV2Command } from '@vendor/sdk'",
          "export const ADDRESS_KINDS = { ipv4: 'ipv4' }",
          "const localV2 = 1",
          { filename: "db/migrations/20260101_plan-v3/up.ts", code: "export const up = 1" },
        ],
        invalid: [
          { code: "class ContentParserService { async isV2() { return true } }", errors: [{ messageId: "versioned" }] },
          { code: "export interface IsContentV2Params { relativePath: string }", errors: [{ messageId: "versioned" }] },
          { code: "export const priceRowsV2 = []", errors: [{ messageId: "versioned" }] },
          { code: "const rows = []; export { rows as rowsV2 }", errors: [{ messageId: "versioned" }] },
          { code: "export const ORDER_PAID_EVENT = 'order.paid.v2'", errors: [{ messageId: "versioned" }] },
          { code: "export const QUEUES = { mail: 'emails-v2' }", errors: [{ messageId: "versioned" }] },
          { code: "const cacheKeyOf = (id: string) => `profile:v2:${id}`", errors: [{ messageId: "versioned" }] },
          { code: "bus.emit('order.paid.v2', {})", errors: [{ messageId: "versioned" }] },
          { code: "@Controller('internal/log/v1') class LogController {}", errors: [{ messageId: "versioned" }] },
          { code: "const picture = 'customers-v2.png'", errors: [{ messageId: "versioned" }] },
          { filename: "src/brain/prices-v2.ts", code: "export const prices = 1", errors: [{ messageId: "versioned" }] },
        ],
      })
  })
})

test("`be-source-form`: named exports only; the Jest global setup of the e2e setup folder is the one default export", () => {
  const slotTester = canonRuleTester({
    languageOptions: { parser: tsParser, ecmaVersion: 2022, sourceType: "module" },
    settings: { starci: { hfs: fixtureHfs() } },
  })
  const SERVICE = at("src/modules/domain/order/order.service.ts")
  const SETUP = at("src/tests/world/global-setup.ts")
  assert.doesNotThrow(() => {
      slotTester.run("no-default-export", noDefaultExport, {
        valid: [
          { filename: SERVICE, code: "export const answer = 42\nexport class OrderService {}" },
          { filename: SERVICE, code: "const a = 1\nexport { a as first }" },
          // the Jest API for a global setup is a default function
          { filename: SETUP, code: "export default async function setup() {}" },
          // a JavaScript tool config is not TypeScript source (the managed eslint.config.mjs default-exports by design)
          { filename: at("eslint.config.mjs"), code: "export default []" },
        ],
        invalid: [
          { filename: SERVICE, code: "export default class OrderService {}", errors: [{ messageId: "default" }] },
          { filename: SERVICE, code: "const a = 1\nexport default a", errors: [{ messageId: "default" }] },
          { filename: SERVICE, code: "const a = 1\nexport { a as default }", errors: [{ messageId: "default" }] },
          { filename: SERVICE, code: "export { default } from \"./other\"", errors: [{ messageId: "default" }] },
          { filename: SERVICE, code: "export { default as Other } from \"./other\"", errors: [{ messageId: "default" }] },
          { filename: SERVICE, code: "const a = 1\nexport = a", errors: [{ messageId: "default" }] },
          // a global-setup name outside the test world, and a world file that is not the global setup
          { filename: at("src/modules/domain/order/global-setup.ts"), code: "export default async function setup() {}", errors: [{ messageId: "default" }] },
          { filename: at("src/tests/world/use-test-world.ts"), code: "export default {}", errors: [{ messageId: "default" }] },
          // a spec is not exempt
          { filename: at("src/modules/domain/order/order.service.spec.ts"), code: "export default {}", errors: [{ messageId: "default" }] },
        ],
      })
  })
})

test("prefer-arrow-export: module-level functions use arrow const except generators, overloads and asserts predicates", () => {
  assert.doesNotThrow(() => {
    tester.run("prefer-arrow-export", preferArrowExport, {
      valid: [
        "export const format = (v: string) => v",
        "const helper = () => 1",
        "const bootstrap = async (): Promise<void> => {}",
        // nested function declarations are not module-level
        "export const run = () => { function inner() { return 1 } return inner() }",
        // (a) generator functions
        "function* ids() { yield 1 }",
        "export function* ids() { yield 1 }",
        "export async function* stream() { yield 1 }",
        "export default function* defaultGen() { yield 1 }",
        // (b) overload signatures and their matching implementation
        "function parse(v: string): string; function parse(v: number): number; function parse(v: string | number) { return v }",
        "export function parse(v: string): string; export function parse(v: number): number; export function parse(v: string | number) { return v }",
        "export default function parse(v: string): string; export default function parse(v: number): number; export default function parse(v: string | number) { return v }",
        // (c) asserts return type predicates
        "function assertSqlText(_value: string): asserts _value is string {}",
        "export function assertDefined<T>(v: T | undefined): asserts v is T { if (v === undefined) throw new Error('undef') }",
      ],
      invalid: [
        { code: "function format(v: string) { return v }", errors: [{ messageId: "fn" }] },
        { code: "export function format(v: string) { return v }", errors: [{ messageId: "fn" }] },
        { code: "export default function format(v: string) { return v }", errors: [{ messageId: "fn" }] },
        { code: "async function bootstrap(): Promise<void> {}", errors: [{ messageId: "fn" }] },
        { code: "export async function bootstrap(): Promise<void> {}", errors: [{ messageId: "fn" }] },
        { code: "export default async function setup(): Promise<void> {}", errors: [{ messageId: "fn" }] },
        // regular type predicate (non-asserts) can be an arrow function
        { code: "export function isString(v: unknown): v is string { return typeof v === 'string' }", errors: [{ messageId: "fn" }] },
        // unrelated overload does not exempt another function
        { code: "export function other(v: string): string; export function other(v: string) { return v }\nfunction plain() { return 1 }", errors: [{ messageId: "fn" }] },
      ],
    })
  })
})

test("a vendor the app declares by its mark keeps its own version; a name of the app's own does not", (context) => {
  const app = mkdtempSync(join(tmpdir(), "vendor-marks-"))
  context.after(() => rmSync(app, { recursive: true, force: true }))
  writeFileSync(join(app, "hfs.json"), "{}")
  mkdirSync(join(app, "statics", "vendors"), { recursive: true })
  writeFileSync(join(app, "statics", "vendors", "sepay.svg"), "<svg/>")
  const file = (name: string): string => join(app, "be", "src", name)
  // the side the marks are declared for: the cross-file audit resolves `../statics` from here
  const sideTester = canonRuleTester({ languageOptions: { parser: tsParser, ecmaVersion: 2022, sourceType: "module" }, settings: { starci: { hfs: { repoRoot: join(app, "be") } } } })
  assert.doesNotThrow(() => {
    sideTester.run("no-version-in-name", noVersionInName, {
      valid: [{ filename: file("sepay-v2-account.policy.ts"), code: "export const sepayV2Account = { key: 'sepay.v2' }" }],
      invalid: [
        { filename: file("billing-v2.policy.ts"), code: "export const billing = 1", errors: [{ messageId: "versioned" }] },
        { filename: file("sepay-v2-account.policy.ts"), code: "export const billingV2 = 1", errors: [{ messageId: "versioned" }] },
      ],
    })
  })
})
