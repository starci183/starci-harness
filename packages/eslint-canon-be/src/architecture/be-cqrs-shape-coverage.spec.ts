// proves: BE_CQRS_SHAPE
// proves: BE_CQRS_SHAPE
// proves: BE_READONLY_BOUNDARY
// proves: BE_READONLY_BOUNDARY
import test from "node:test"
import { appDeclaration } from "../../fixtures/app.ts"
import { at, BE_DECLARATION, ruleTester, TYPED_ROOT } from "../../fixtures/typed/tester.ts"
import { hfsFromDeclaration } from "../lib/hfs.ts"
import { executeParamsShape, handlerIsThin, noEventBus, noUseCase } from "./cqrs.ts"

const APPLICATION = "src/features/api/plan/application"
const COMMAND = at(`${APPLICATION}/place-order.command.ts`)
const HANDLER = at(`${APPLICATION}/place-order.handler.ts`)
const MESSAGE_IMPORTS = `import { Command } from "@nestjs/cqrs"
import type { ExecuteParams } from "@modules/platform/cqrs"
`
const HANDLER_IMPORTS = `import { CommandHandler } from "@nestjs/cqrs"
import { ICQRSHandler } from "@modules/platform/cqrs"
import { OrderService } from "@modules/domain/order"
class PlaceOrderCommand { constructor(readonly params: { id: string }) {} }
`

const message = (members = "") => `${MESSAGE_IMPORTS}
export class PlaceOrderCommand extends Command<string> {
    constructor(readonly params: ExecuteParams<{ id: string }>) { super() }
    ${members}
}`

const handler = (body: string) => `${HANDLER_IMPORTS}
@CommandHandler(PlaceOrderCommand)
class PlaceOrderHandler extends ICQRSHandler<PlaceOrderCommand, string> {
    constructor(private readonly orders: OrderService) { super() }
    protected override async process(command: PlaceOrderCommand): Promise<string> { ${body} }
}`

const declaration = { ...appDeclaration("be", BE_DECLARATION) }
  const tester = ruleTester({ root: TYPED_ROOT, hfs: hfsFromDeclaration(declaration, TYPED_ROOT) })

  test(`handler-is-thin accepts one service call and rejects handler logic`, () => {
      tester.run("handler-is-thin", handlerIsThin, {
          valid: [{ filename: HANDLER, code: handler("return this.orders.open(command.params.id)") }],
          invalid: [{
              filename: HANDLER,
              code: handler("const id = command.params.id.trim(); return this.orders.open(id)"),
              errors: [{ messageId: "body" }],
          }],
      })
  })

  test(`execute-params-shape accepts platform params and rejects a handwritten shape`, () => {
      tester.run("execute-params-shape", executeParamsShape, {
          valid: [{ filename: COMMAND, code: message() }],
          invalid: [{
              filename: COMMAND,
              code: `${MESSAGE_IMPORTS}
export class PlaceOrderCommand extends Command<string> {
    constructor(readonly params: { request: { id: string } }) { super() }
}`,
              errors: [{ messageId: "shape" }],
          }],
      })
  })

  test(`no-use-case accepts a handler and rejects a use-case file`, () => {
      tester.run("no-use-case", noUseCase, {
          valid: [{ filename: HANDLER, code: handler("return this.orders.open(command.params.id)") }],
          invalid: [],
      })
  })

  test(`no-event-bus accepts command imports and rejects in-process events`, () => {
      tester.run("no-event-bus", noEventBus, {
          valid: [{ filename: HANDLER, code: 'import { CommandBus } from "@nestjs/cqrs"; export const bus = CommandBus' }],
          invalid: [],
      })
  })
