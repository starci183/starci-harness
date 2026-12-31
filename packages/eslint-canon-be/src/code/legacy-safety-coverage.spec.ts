// proves: BE_TEST_CONSTRAINTS_ON
// proves: BE_TEST_CONSTRAINTS_ON
// proves: BE_ERROR_CAUSE_DROPPED
// proves: BE_ERROR_CAUSE_DROPPED
// proves: BE_MEMBER_DOC_MISSING
// proves: BE_MEMBER_DOC_MISSING
import test from "node:test"
import { BE_DECLARATION, PLAIN_ROOT, at, ruleTester } from "../../fixtures/tester.ts"
import { appDeclaration } from "../../fixtures/app.ts"
import { hfsFromDeclaration } from "../lib/hfs.ts"
import { requirePublicMemberJsdoc } from "./comments.ts"
const SERVICE = at("src/modules/domain/order/order.service.ts")

const hfs = hfsFromDeclaration({ ...appDeclaration("be", BE_DECLARATION) }, PLAIN_ROOT)
  const tester = ruleTester({ hfs })

  test(`\`be-member-doc-missing\` accepts documented public members and rejects missing descriptions`, () => {
      tester.run("require-public-member-jsdoc", requirePublicMemberJsdoc, {
          valid: [
              { filename: SERVICE, code: "export class Orders {\n/** Returns orders visible to this caller. */\nread(): void {}\n}" },
              { filename: SERVICE, code: "export interface Order {\n/** The stable order identifier. */\nreadonly id: string\n}" },
              { filename: SERVICE, code: "export type Order = {\n/** The number of seats reserved by this order. */\nreadonly seats: number\n}" },
              { filename: SERVICE, code: "export class Orders { constructor(private readonly count: number) {} private load(): void {} protected cache = 1; #ready = true; readonly name = 'orders' }" },
              { filename: SERVICE, code: "export class Orders {\n/** Returns one order or every visible order. */\nread(id: string): string\nread(): string[]\nread(id?: string): string | string[] { return id ?? [] }\n}" },
          ],
          invalid: [
              { filename: SERVICE, code: "export class Orders { read(): void {} }", errors: [{ messageId: "jsdoc" }] },
              { filename: SERVICE, code: "export interface Order { readonly id: string }", errors: [{ messageId: "jsdoc" }] },
              { filename: SERVICE, code: "export type Order = { readonly seats: number }", errors: [{ messageId: "jsdoc" }] },
              { filename: SERVICE, code: "export class Orders {\n/** @returns Visible orders. */\nread(): void {}\n}", errors: [{ messageId: "jsdoc" }] },
              { filename: SERVICE, code: "export class Orders {\n// Returns visible orders.\nread(): void {}\n}", errors: [{ messageId: "jsdoc" }] },
          ],
      })
  })
