import { Test } from "@nestjs/testing"
import { TasksErrorCode } from "./errors/tasks.error"
import { taskTitle } from "./tasks.policy"

const TASK_TITLE: unique symbol = Symbol("tasks.title")

describe("taskTitle", () => {
    let subject: typeof taskTitle

    beforeEach(async () => {
        const moduleRef = await Test.createTestingModule({
            providers: [{ provide: TASK_TITLE, useFactory: () => taskTitle }],
        }).compile()
        subject = moduleRef.get<typeof taskTitle>(TASK_TITLE)
    })

    it("trims both ends and preserves spaces inside the title", () => {
        expect(subject("  Draft  plan\t")).toBe("Draft  plan")
        expect(subject(" A ")).toBe("A")
    })

    it("counts code points after trimming at the upper limit", () => {
        const title = String.fromCodePoint(0x1d400).repeat(120)

        expect(subject(` ${title} `)).toBe(title)
        expect(() => subject(`${title}B`)).toThrow(TasksErrorCode.TitleInvalid)
    })

    it("rejects empty, whitespace-only and overlong titles", () => {
        expect(() => subject("")).toThrow(TasksErrorCode.TitleInvalid)
        expect(() => subject(" \t ")).toThrow(TasksErrorCode.TitleInvalid)
        expect(() => subject("a".repeat(121))).toThrow(TasksErrorCode.TitleInvalid)
    })
})
