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
import { at, plainTester } from "../../fixtures/tester.ts"
import { noInlineObjectType, rules } from "./type-safety.ts"

const tester = plainTester()

const SOURCE = at("apps/web/src/modules/api/client.ts")

test("every rule this law declares is exported under its published name", () => {
  for (const [name, rule] of Object.entries(rules)) {
    assert.ok(rule && rule.meta && rule.create, `${name} is not a rule`)
  }
})

test("every inline object type takes a named type across all FE files including specs", () => {
  const SPEC = at("apps/web/src/modules/api/client.spec.ts")
  const AMBIENT = at("apps/web/src/types/env.d.ts")
  assert.doesNotThrow(() => tester.run("no-inline-object-type", noInlineObjectType, {
    valid: [
      // the type of an exported component's parameter is `public-component-signature`'s one finding
      { filename: at("apps/web/src/components/leaves/Amount/index.tsx"), code: "export const Amount = (props: { value: string }) => <span>{props.value}</span>" },
      // a filter picks a member of a union and describes no value
      'const picked = (event: Extract<Event, { kind: "a" }>) => event',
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
      // said once, of the outermost type
      { code: "const read = (row: { at: { from: string; to: string } }) => row", errors: [{ messageId: "inlineObjectType" }] },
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
