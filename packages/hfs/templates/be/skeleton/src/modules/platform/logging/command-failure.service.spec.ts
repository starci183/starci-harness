import { Test } from "@nestjs/testing"
import { mock } from "@starci/jest-preset"
import { createCommandFailureHandler } from "./command-failure.service"
import { LoggingLogEvent } from "./logging.log-events"
import type { Logger } from "./logging.port"

const FUNCTIONS: unique symbol = Symbol("logging.command-failure")
const functions = { createCommandFailureHandler }

describe("createCommandFailureHandler", () => {
    const before = process.exitCode
    let subject: typeof functions
    beforeEach(async () => {
        const moduleRef = await Test.createTestingModule({
            providers: [{ provide: FUNCTIONS, useValue: { createCommandFailureHandler } }],
        }).compile()
        subject = moduleRef.get<typeof functions>(FUNCTIONS)
    })
    afterEach(() => {
        process.exitCode = before
    })

    it("logs the failure and makes the process exit non-zero", () => {
        const logger = mock<Logger>()
        const failure = new Error("refused")

        subject.createCommandFailureHandler(logger)(failure)

        expect(logger.error).toHaveBeenCalledWith(LoggingLogEvent.CommandFailed, failure, { service: "cli" })
        expect(process.exitCode).toBe(1)
    })
})
