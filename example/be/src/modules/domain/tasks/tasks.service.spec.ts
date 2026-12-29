import "reflect-metadata"
import { Test } from "@nestjs/testing"
import { LessThan } from "typeorm"
import {
    builder,
    FakeClock,
    fakeIds,
    mockEntityManager,
    type MockEntityManager,
    queueQueryBuilders,
} from "@starci/jest-preset"
import { CORE_ENTITY_MANAGER } from "@modules/platform/database"
import { TasksErrorCode } from "./errors/tasks.error"
import { TaskEntity } from "./persistence/entities"
import { TasksService } from "./tasks.service"

const ids = fakeIds()
const OWNER = ids.next()
const OTHER = ids.next()
const PREVIOUS_ID = ids.next()
const ID = ids.next()
const CREATED_AT = new FakeClock("2026-02-03T04:05:06.123Z").now()
const taskOf = builder<TaskEntity>({
    id: ID,
    ownerUserId: OWNER,
    title: "Draft plan",
    done: false,
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
})

const build = async (entityManager: MockEntityManager = mockEntityManager()) => {
    const moduleRef = await Test.createTestingModule({
        providers: [TasksService, { provide: CORE_ENTITY_MANAGER, useValue: entityManager }],
    }).compile()
    return { subject: moduleRef.get(TasksService), entityManager }
}

const createCases = () => {
    it("inserts an unfinished task for the caller with the supplied id and trimmed title", async () => {
        const { subject, entityManager } = await build()
        const [insert] = queueQueryBuilders(entityManager, [{ execute: { raw: [{ id: ID }] } }])

        expect(await subject.create(OWNER, ID, "  Draft plan ")).toEqual({
            id: ID,
            title: "Draft plan",
            done: false,
        })
        expect(entityManager.createQueryBuilder).toHaveBeenCalledWith(TaskEntity, "task")
        expect(insert?.callsOf("insert")).toEqual([[]])
        expect(insert?.callsOf("into")).toEqual([[TaskEntity]])
        expect(insert?.callsOf("values")).toEqual([[{ id: ID, ownerUserId: OWNER, title: "Draft plan", done: false }]])
        expect(insert?.callsOf("orIgnore")).toEqual([[]])
        expect(insert?.callsOf("returning")).toEqual([["id"]])
    })

    it("refuses a duplicate id without overwriting or reading the existing task", async () => {
        const { subject, entityManager } = await build()
        queueQueryBuilders(entityManager, [{ execute: { raw: [] } }])

        await expect(subject.create(OTHER, ID, "Replace")).rejects.toMatchObject({
            code: TasksErrorCode.AlreadyExists,
        })
        expect(entityManager.createQueryBuilder).toHaveBeenCalledTimes(1)
    })

    it("rejects a blank title before inserting", async () => {
        const { subject, entityManager } = await build()

        await expect(subject.create(OWNER, ID, "   ")).rejects.toMatchObject({ code: TasksErrorCode.TitleInvalid })
        expect(entityManager.createQueryBuilder).not.toHaveBeenCalled()
    })
}

const listCases = () => {
    it("returns an empty page for an owner with no tasks at the maximum page size", async () => {
        const { subject, entityManager } = await build(mockEntityManager({ find: [TaskEntity, []] }))

        expect(await subject.list(OTHER, { first: 100, after: null })).toEqual({
            nodes: [],
            pageInfo: { endCursor: null, hasNextPage: false },
        })
        expect(entityManager.find).toHaveBeenCalledWith(TaskEntity, {
            where: { ownerUserId: OTHER },
            order: { createdAt: "DESC", id: "DESC" },
            take: 101,
        })
    })

    it("pages from the last visible task and scopes both sides of a timestamp tie to the owner", async () => {
        const previous = taskOf({ id: PREVIOUS_ID, title: "Review", done: true })
        const { subject, entityManager } = await build(
            mockEntityManager({
                find: [
                    [TaskEntity, [taskOf(), previous]],
                    [TaskEntity, [previous]],
                ],
            }),
        )

        const first = await subject.list(OWNER, { first: 1 })
        expect(first.nodes).toEqual([{ id: ID, title: "Draft plan", done: false }])
        expect(first.pageInfo.hasNextPage).toBe(true)
        const next = await subject.list(OWNER, { first: 1, after: first.pageInfo.endCursor })

        expect(entityManager.find).toHaveBeenNthCalledWith(2, TaskEntity, {
            where: [
                { ownerUserId: OWNER, createdAt: LessThan(CREATED_AT) },
                { ownerUserId: OWNER, createdAt: CREATED_AT, id: LessThan(ID) },
            ],
            order: { createdAt: "DESC", id: "DESC" },
            take: 2,
        })
        expect(next.nodes).toEqual([{ id: PREVIOUS_ID, title: "Review", done: true }])
        expect(next.pageInfo.hasNextPage).toBe(false)
    })

    it("refuses another owner's cursor before reading that page", async () => {
        const { subject, entityManager } = await build(
            mockEntityManager({ find: [TaskEntity, [taskOf(), taskOf({ id: PREVIOUS_ID })]] }),
        )
        const { pageInfo } = await subject.list(OWNER, { first: 1 })

        await expect(subject.list(OTHER, { first: 1, after: pageInfo.endCursor })).rejects.toMatchObject({
            code: TasksErrorCode.PageInvalid,
        })
        expect(entityManager.find).toHaveBeenCalledTimes(1)
    })

    it("refuses invalid sizes and malformed cursors before a read", async () => {
        const { subject, entityManager } = await build()
        const invalid = { code: TasksErrorCode.PageInvalid }

        await expect(subject.list(OWNER, { first: 0 })).rejects.toMatchObject(invalid)
        await expect(subject.list(OWNER, { first: 101 })).rejects.toMatchObject(invalid)
        await expect(subject.list(OWNER, { first: 1.5 })).rejects.toMatchObject(invalid)
        await expect(subject.list(OWNER, { first: 1, after: "invalid" })).rejects.toMatchObject(invalid)
        expect(entityManager.find).not.toHaveBeenCalled()
    })
}

const updateCases = () => {
    it("changes the title and completion state in one owner-scoped write", async () => {
        const { subject, entityManager } = await build()
        const updated = { id: ID, title: "Review plan", done: true }
        const [update] = queueQueryBuilders(entityManager, [{ execute: { raw: [updated] } }])

        expect(await subject.update(OWNER, ID, " Review plan ", true)).toEqual(updated)
        expect(entityManager.createQueryBuilder).toHaveBeenCalledWith(TaskEntity, "task")
        expect(update?.callsOf("update")).toEqual([[]])
        expect(update?.callsOf("set")).toEqual([[{ title: "Review plan", done: true }]])
        expect(update?.callsOf("where")).toEqual([[{ id: ID, ownerUserId: OWNER }]])
        expect(update?.callsOf("returning")).toEqual([["id, title, done"]])
    })

    it("refuses a malformed completion flag returned by the database", async () => {
        const { subject, entityManager } = await build()
        queueQueryBuilders(entityManager, [{ execute: { raw: [{ id: ID, title: "Review", done: "false" }] } }])

        await expect(subject.update(OWNER, ID, "Review", false)).rejects.toMatchObject({
            code: "DATABASE_RETURNING_ROW_REJECTED",
        })
    })

    it("treats a task outside the caller's scope as missing", async () => {
        const { subject, entityManager } = await build()
        const [update] = queueQueryBuilders(entityManager, [{ execute: { raw: [] } }])

        await expect(subject.update(OTHER, ID, "Reopen", false)).rejects.toMatchObject({
            code: TasksErrorCode.NotFound,
        })
        expect(update?.callsOf("where")).toEqual([[{ id: ID, ownerUserId: OTHER }]])
        expect(update?.callsOf("set")).toEqual([[{ title: "Reopen", done: false }]])
    })

    it("rejects a long title before the write", async () => {
        const { subject, entityManager } = await build()

        await expect(subject.update(OWNER, ID, "a".repeat(121), false)).rejects.toMatchObject({
            code: TasksErrorCode.TitleInvalid,
        })
        expect(entityManager.createQueryBuilder).not.toHaveBeenCalled()
    })
}

const deleteCases = () => {
    it("removes one task scoped to the caller", async () => {
        const { subject, entityManager } = await build(mockEntityManager({ delete: [TaskEntity, { affected: 1 }] }))

        await expect(subject.delete(OWNER, ID)).resolves.toBeUndefined()
        expect(entityManager.delete).toHaveBeenCalledWith(TaskEntity, { id: ID, ownerUserId: OWNER })
    })

    it("returns the same refusal for an absent task and one owned by someone else", async () => {
        const { subject, entityManager } = await build(mockEntityManager({ delete: [TaskEntity, { affected: 0 }] }))

        await expect(subject.delete(OTHER, ID)).rejects.toMatchObject({ code: TasksErrorCode.NotFound })
        await expect(subject.delete(OWNER, ID)).rejects.toMatchObject({ code: TasksErrorCode.NotFound })
        expect(entityManager.delete).toHaveBeenNthCalledWith(1, TaskEntity, { id: ID, ownerUserId: OTHER })
        expect(entityManager.delete).toHaveBeenNthCalledWith(2, TaskEntity, { id: ID, ownerUserId: OWNER })
    })
}

describe("TasksService", () => {
    describe("create", createCases)
    describe("list", listCases)
    describe("update", updateCases)
    describe("delete", deleteCases)
})
