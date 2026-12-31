/**
 * Twin tests for the thin-feature law (`be-feature-thin` `BE_FEATURE_THIN`).
 *
 *   node --test src/architecture/feature-thin.spec.ts
 */
// proves: HFS_FEATURE_LOGIC_ROLE
import assert from "node:assert/strict"
import test from "node:test"
import { BE_DECLARATION, PLAIN_ROOT, at, ruleTester } from "../../fixtures/tester.ts"
import { appDeclaration } from "../../fixtures/app.ts"
import { hfsFromDeclaration } from "../lib/hfs.ts"
import { featureLogicRole, rules } from "./feature-thin.ts"

const HANDLER = at("src/features/api/checkout/application/place-order.handler.ts")
const COMMAND = at("src/features/api/checkout/application/place-order.command.ts")
const DOMAIN_SERVICE = at("src/modules/domain/order/order.service.ts")

const GRAPHQL_TYPE = at("src/features/api/checkout/transport/graphql/dto/price.type.ts")

test("every rule this law declares is exported under its published name", () => {
    for (const [name, rule] of Object.entries(rules)) assert.ok(rule && rule.meta && rule.create, `${name} is not a rule`)
    const logic = featureLogicRole.meta.messages.logic
    assert.ok(logic)
    assert.match(logic, /^\[HFS_FEATURE_LOGIC_ROLE\] /)
})

test(`feature-logic-role: non-door feature roles cannot hide logic`, () => {
      const hfs = hfsFromDeclaration({ ...appDeclaration("be", BE_DECLARATION) }, PLAIN_ROOT)
      const support = (role: string) => at(`src/features/api/checkout/application/support/price.${role}.ts`)
      const data = `export interface PriceInput { readonly id: string }
export type PriceResult = Readonly<{ id: string }>
export const PRICE_LABELS = { accepted: "accepted", rejected: "rejected", offset: -1 } as const
export class PriceInputData { constructor(readonly id: string) {} }`
      const logic = { messageId: "logic" }
      ruleTester({ hfs }).run("feature-logic-role", featureLogicRole, {
          valid: [
              // The suffix alone does not reject a support file: data and contracts are valid.
              ...["policy", "guard", "client", "filter", "interceptor", "projection", "contracts"].map((role) => ({ filename: support(role), code: data })),
              { filename: COMMAND, code: "export class PlaceOrderCommand { constructor(readonly orderId: string) {} }" },
              ...["Command", "Query"].map((base) => ({
                  filename: at(`src/features/api/checkout/application/place-order.${base.toLowerCase()}.ts`),
                  code: `import { ${base} as DataBase } from "@nestjs/cqrs"; export class PlaceOrder extends DataBase<string> { constructor(readonly orderId: string) { super() } }`,
              })),
              {
                  filename: COMMAND,
                  code: 'import * as Cqrs from "@nestjs/cqrs"; export class PlaceOrder extends Cqrs.Command<string> { constructor(readonly orderId: string) { super() } }',
              },
              // DTO metadata and a signed literal type execute no business logic.
              {
                  filename: support("input"),
                  code: `import { Inject } from "@nestjs/common"
export class PriceInput {
    @Inject("PRICE") readonly price!: number
    readonly delta: -1 = -1
}`,
              },
              // Nest feature composition keeps its own laws.
              {
                  filename: at("src/features/api/checkout/checkout.module.ts"),
                  code: 'import { Module } from "@nestjs/common"; @Module({ providers: [] }) export class CheckoutModule {}',
              },
              // `be-feature-thin` remains the sole thin-role judge; no duplicate findings from `feature-logic-role`.
              { filename: HANDLER, code: "export const choose = (ok: boolean) => ok ? 1 : 0" },
              { filename: DOMAIN_SERVICE, code: "export const choose = (ok: boolean) => ok ? 1 : 0" },
              // A top-level registerEnumType is the schema enum declaration, allowed in a graphql transport `.type.ts`.
              { filename: GRAPHQL_TYPE, code: `import { registerEnumType } from "@nestjs/graphql"
export enum Status { open = "open" }
registerEnumType(Status, { name: "Status" })` },
              { filename: support("policy").replace(".ts", ".spec.ts"), code: "if (true) throw new Error('proof')" },
              { filename: support("policy").replace(".ts", ".d.ts"), code: "export declare const x: number" },
          ],
          invalid: [
              // V-01: changing a handler suffix to a support role cannot hide the decision.
              ...["policy", "guard", "client", "filter", "interceptor", "projection", "contracts"].map((role) => ({
                  filename: support(role),
                  code: "export class PricePolicy { choose(ok: boolean): number { if (ok) return 1; return 0 } }",
                  errors: [logic],
              })),
              { filename: support("policy"), code: "export const choose = (ok: boolean) => ok ? 1 : 0", errors: [logic] },
              { filename: support("guard"), code: "export const choose = (ok: boolean) => ok && 'accepted'", errors: [logic] },
              { filename: support("projection"), code: "export function choose(ids: string[]): void { for (const id of ids) { const same = id } }", errors: [logic] },
              { filename: support("filter"), code: "export function choose(): number { try { return 1 } catch { return 0 } }", errors: [logic] },
              { filename: support("policy"), code: "export const add = (x: number, y: number) => x + y", errors: [logic] },
              { filename: support("policy"), code: "export const negate = (ok: boolean) => !ok", errors: [logic] },
              { filename: support("policy"), code: 'export const label = (id: string) => `price:${id}`', errors: [logic] },
              { filename: support("client"), code: 'export const parse = (text: string) => JSON.parse(text)', errors: [logic] },
              { filename: support("policy"), code: 'declare const mutate: (parts: TemplateStringsArray) => void; export const execute = () => mutate`delivery`', errors: [logic] },
              { filename: support("contracts"), code: "export const now = new Date()", errors: [logic] },
              // The exemption is for the graphql transport `.type.ts` only: another role, another slot, a nested call or another import still fail.
              { filename: support("policy"), code: `import { registerEnumType } from "@nestjs/graphql"
export enum Status { open = "open" }
registerEnumType(Status, { name: "Status" })`, errors: [logic] },
              { filename: at("src/features/api/checkout/transport/graphql/dto/price.input.ts"), code: `import { registerEnumType } from "@nestjs/graphql"
export enum Status { open = "open" }
registerEnumType(Status, { name: "Status" })`, errors: [logic] },
              { filename: at("src/features/api/checkout/transport/http/dto/price.type.ts"), code: `import { registerEnumType } from "@nestjs/graphql"
export enum Status { open = "open" }
registerEnumType(Status, { name: "Status" })`, errors: [logic] },
              { filename: GRAPHQL_TYPE, code: `import { registerEnumType } from "@nestjs/graphql"
export enum Status { open = "open" }
export const register = () => { registerEnumType(Status, { name: "Status" }) }`, errors: [logic] },
              { filename: GRAPHQL_TYPE, code: `import { registerEnumType } from "./local"
export enum Status { open = "open" }
registerEnumType(Status, { name: "Status" })`, errors: [logic] },
              { filename: GRAPHQL_TYPE, code: `import { registerEnumType } from "@nestjs/graphql"
export enum Status { open = "open" }
registerEnumType(Status, { name: "Status" })
console.log("x")`, errors: [logic] },
              // A module suffix under support/ cannot buy the composition exception.
              { filename: support("module"), code: 'export const parsed = JSON.parse("{}")', errors: [logic] },
              // Only the decorator application is metadata; an inner executable call is judged.
              {
                  filename: support("input"),
                  code: 'import { Inject } from "@nestjs/common"; @Inject(JSON.parse("{}")) export class PriceInput {}',
                  errors: [logic],
              },
              { filename: COMMAND, code: "export class PlaceOrderCommand { choose(ok: boolean): number { if (ok) return 1; return 0 } }", errors: [logic] },
              // A local lookalike or a base initializer with input is executable work, not Nest data initialization.
              { filename: COMMAND, code: "class Command {}; export class PlaceOrder extends Command { constructor() { super() } }", errors: [logic] },
              { filename: COMMAND, code: 'import { Command } from "@nestjs/cqrs"; export class PlaceOrder extends Command<string> { constructor(readonly id: string) { super(id) } }', errors: [logic] },
          ],
      })
  })
