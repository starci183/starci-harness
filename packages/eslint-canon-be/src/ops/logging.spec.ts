import test from "node:test"
import { at, plainTester } from "../../fixtures/tester.ts"
import { noInterpolatedLogMessage } from "./logging.ts"

const SERVICE = at("src/modules/domain/order/order.service.ts")
const inService = (call: string): string => `import { InjectLogger, type Logger } from "@modules/platform/logging"
import { OrderLogEvent } from "./order.log-events"
class OrderService { constructor(@InjectLogger() private readonly logger: Logger) {} pay(id: string, error: Error) { ${call} } }`

test("no-interpolated-log-message: a log call names an event and gives the rest as fields", () => {
    plainTester().run("no-interpolated-log-message", noInterpolatedLogMessage, {
        valid: [
            { filename: SERVICE, code: inService("this.logger.info(OrderLogEvent.Paid, { id })") },
            { filename: SERVICE, code: inService("this.logger.error(OrderLogEvent.Failed, error)") },
            { filename: SERVICE, code: 'const audit = { info: (text: string) => text }\naudit.info("paid")' },
            { filename: at("src/modules/platform/logging/json-logger.service.ts"), code: inService('this.logger.info("started")') },
            { filename: at("src/modules/domain/order/order.service.spec.ts"), code: inService('this.logger.info("started")') },
        ],
        invalid: [
            { filename: SERVICE, code: inService('this.logger.info("order paid", { id })'), errors: [{ messageId: "message", data: { level: "info" } }] },
            { filename: SERVICE, code: inService("this.logger.warn(`order ${id} is late`)"), errors: [{ messageId: "message" }] },
            { filename: SERVICE, code: inService('this.logger.error("order " + id, error)'), errors: [{ messageId: "message" }] },
        ],
    })
})
