/**
 * Twin tests for the type-safety rule.
 *
 *   node --test src/code/type-safety.spec.ts
 *
 * The single cast is the case that matters. `x as T` is a narrowing the compiler can still partly
 * check, and forbidding it would make the rule an argument rather than a boundary - so the valid
 * cases pin that difference down, and the test exemption pins down the one file kind that has to
 * build values the types forbid.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { at, slotTester } from "../../fixtures/typed/tester.ts"
import { noDoubleCast, noExplicitAny, noInlineObjectType, noNonNullAssertion, noTypeAssertion, rules } from "./type-safety.ts"

const tester = slotTester()

const SOURCE = at("apps/web/src/modules/api/client.ts")
const TOOLING = at("apps/web/next.config.ts")

test("every rule this law declares is exported under its published name", () => {
  for (const [name, rule] of Object.entries(rules)) {
    assert.ok(rule && rule.meta && rule.create, `${name} is not a rule`)
  }
})

test("contexts/code/shared/typing/no-escape.yaml: a cast through unknown erases what the compiler knew", () => {
  assert.doesNotThrow(() => tester.run("no-double-cast", noDoubleCast, {
    valid: [
      // a single cast is not this rule's business: `no-type-assertion` judges it
      { filename: SOURCE, code: "const row = payload as ResumeRow" },
      // narrowing FROM unknown is the shape this rule is asking for
      { filename: SOURCE, code: "const answer: unknown = parse(text)" },
      { filename: SOURCE, code: "const n = value as unknown" },
      // tooling and config sit in no product tier
      { filename: TOOLING, code: "const n = value as unknown as Config" },
    ],
    invalid: [
      {
        filename: SOURCE,
        code: "const row = payload as unknown as ResumeRow",
        errors: [{ messageId: "double" }],
      },
      {
        filename: SOURCE,
        code: "const op = build() as unknown as Operation",
        errors: [{ messageId: "double" }],
      },
    ],
  }))
})

test("contexts/code/shared/typing/no-escape.yaml: an assertion is a claim the compiler cannot check", () => {
  assert.doesNotThrow(() => tester.run("no-type-assertion", noTypeAssertion, {
    valid: [
      { filename: SOURCE, code: "const tones = ['a', 'b'] as const" },
      { filename: SOURCE, code: "const n = value as unknown" },
      { filename: SOURCE, code: "const row = payload satisfies ResumeRow" },
      { filename: SOURCE, code: "const row = isRow(payload) ? payload : null" },
      // the outer half of a cast through unknown is no-double-cast's finding, not a second one here
      { filename: SOURCE, code: "const row = payload as unknown as ResumeRow" },
      { filename: TOOLING, code: "const row = payload as ResumeRow" },
    ],
    invalid: [
      { filename: SOURCE, code: "const row = payload as ResumeRow", errors: [{ messageId: "assertion" }] },
      // a shared package is product source
      { filename: at("packages/app-ui/src/leaves/Badge/index.tsx"), code: "const row = payload as ResumeRow", errors: [{ messageId: "assertion" }] },
      { filename: SOURCE, code: "const el = node as HTMLElement", errors: [{ messageId: "assertion" }] },
      { filename: SOURCE, code: "const key = id as never", errors: [{ messageId: "assertion" }] },
      { filename: SOURCE, code: "const row = <ResumeRow>payload", errors: [{ messageId: "assertion" }] },
      {
        filename: SOURCE,
        code: "const rows = (a as Row[]).concat(b as Row[])",
        errors: [{ messageId: "assertion" }, { messageId: "assertion" }],
      },
    ],
  }))
})

test("contexts/code/shared/typing/no-escape.yaml: a non-null assertion proves nothing", () => {
  assert.doesNotThrow(() => tester.run("no-non-null-assertion", noNonNullAssertion, {
    valid: [
      { filename: SOURCE, code: "const first = rows[0] ?? fallback" },
      { filename: SOURCE, code: "if (row) use(row.id)" },
    ],
    invalid: [
      { filename: SOURCE, code: "const first = rows[0]!", errors: [{ messageId: "bang" }] },
      { filename: SOURCE, code: "use(message.providerOutboxId!)", errors: [{ messageId: "bang" }] },
      { filename: SOURCE, code: "const n = a!.b!.c", errors: [{ messageId: "bang" }, { messageId: "bang" }] },
    ],
  }))
})

test("contexts/code/shared/typing/no-escape.yaml: any turns checking off", () => {
  assert.doesNotThrow(() => tester.run("no-explicit-any", noExplicitAny, {
    valid: [
      { filename: SOURCE, code: "const x: unknown = 1" },
      { filename: SOURCE, code: "const anything = 1" },
    ],
    invalid: [
      { filename: SOURCE, code: "const x: any = 1", errors: [{ messageId: "any" }] },
      { filename: SOURCE, code: "function f(a: Array<any>): void {}", errors: [{ messageId: "any" }] },
      { filename: SOURCE, code: "const x = y as any", errors: [{ messageId: "any" }] },
    ],
  }))
})

test("every inline object type takes a named type across all FE files including specs", () => {
  const SPEC = at("apps/web/src/modules/api/client.spec.ts")
  const AMBIENT = at("apps/web/src/types/env.d.ts")
  assert.doesNotThrow(() => tester.run("no-inline-object-type", noInlineObjectType, {
    valid: [
      { filename: SOURCE, code: "export const load = (input: LoadParams): Promise<LoadResult> => run(input)" },
      { filename: SOURCE, code: "type Item = { readonly id: string }" },
      { filename: SOURCE, code: 'type Outcome = { readonly kind: "ok"; readonly id: string } | { readonly kind: "err"; readonly code: string }' },
      { filename: SOURCE, code: "type Frozen = Readonly<{ readonly id: string }>" },
      { filename: SOURCE, code: "type Patch = Partial<{ readonly id: string }>" },
      { filename: SOURCE, code: "type Complete = Required<{ readonly id?: string }>" },
      { filename: SOURCE, code: "export const configure = (options: {}) => options" },
      { filename: AMBIENT, code: "export declare const config: { readonly url: string }" },
      { filename: SOURCE, code: 'declare module "next" { interface Props { meta: { readonly id: string } } }' },
      { filename: SOURCE, code: "declare global { interface Window { appState: { readonly ready: boolean } } }" },
    ],
    invalid: [
      { filename: SPEC, code: "const mock = (input: { readonly id: string }): { readonly ok: boolean } => ({ ok: true })", errors: [{ messageId: "inlineObjectType" }, { messageId: "inlineObjectType" }] },
      { filename: SOURCE, code: "export const load = async (): Promise<{ readonly url: string } | undefined> => undefined", errors: [{ messageId: "inlineObjectType", data: { position: "return type" } }] },
      { filename: SOURCE, code: "export const rows: ReadonlyArray<{ readonly id: string }> = []", errors: [{ messageId: "inlineObjectType", data: { position: "variable" } }] },
      { filename: SOURCE, code: "export const list = (xs: { readonly id: string }[]) => xs", errors: [{ messageId: "inlineObjectType", data: { position: "parameter" } }] },
      { filename: SOURCE, code: "export type Nested = { readonly inner: { readonly x: number } }", errors: [{ messageId: "inlineObjectType", data: { position: "property signature" } }] },
      { filename: SOURCE, code: "export type Lookup = Record<string, { readonly a: number }>", errors: [{ messageId: "inlineObjectType", data: { position: "type argument" } }] },
      { filename: SOURCE, code: "export const run = () => useState<{ readonly open: boolean }>({ open: false })", errors: [{ messageId: "inlineObjectType", data: { position: "type argument" } }] },
      { filename: SOURCE, code: "export class Box { readonly prop: { readonly a: number } = { a: 1 } }", errors: [{ messageId: "inlineObjectType", data: { position: "class property" } }] },
    ],
  }))
})
