import { Injectable } from "@nestjs/common"
import { LessThan, type EntityManager } from "typeorm"
import { InjectEntityManagerOf, returnedRows, rowShape } from "@modules/platform/database"
import { decodeCursor, encodeCursor, MAX_PAGE_SIZE, type PageArgs } from "@modules/platform/pagination"
import { TasksError, TasksErrorCode } from "./errors/tasks.error"
import { TaskEntity } from "./persistence/entities"
import type { TaskConnectionView, TaskView } from "./tasks.contracts"
import { taskTitle, toTask } from "./tasks.policy"

@Injectable()
/** Owns the tasks table and scopes every operation to the verified account. */
export class TasksService {
    constructor(@InjectEntityManagerOf("core") private readonly entityManager: EntityManager) {}

    /** Lists the owner's newest tasks first, breaking timestamp ties by descending id. */
    async list(ownerUserId: string, page: PageArgs): Promise<TaskConnectionView> {
        const { first, after } = page
        const scope = `tasks:${ownerUserId}`
        const hasCursor = after !== null && after !== undefined
        const cursor = hasCursor ? decodeCursor(scope, after) : null
        if (!Number.isInteger(first) || first < 1 || first > MAX_PAGE_SIZE || (hasCursor && cursor === null)) {
            throw new TasksError({ code: TasksErrorCode.PageInvalid })
        }
        const rows = await this.entityManager.find(TaskEntity, {
            where:
                cursor === null
                    ? { ownerUserId }
                    : [
                          { ownerUserId, createdAt: LessThan(cursor.createdAt) },
                          { ownerUserId, createdAt: cursor.createdAt, id: LessThan(cursor.id) },
                      ],
            order: { createdAt: "DESC", id: "DESC" },
            take: first + 1,
        })
        const visible = rows.slice(0, first)
        const last = visible.at(-1)
        return {
            nodes: visible.map((row) => toTask(row)),
            pageInfo: {
                endCursor: last === undefined ? null : encodeCursor(scope, last),
                hasNextPage: rows.length > first,
            },
        }
    }

    /** Inserts once per supplied id. A duplicate never overwrites or reads the original task. */
    async create(ownerUserId: string, id: string, title: string): Promise<TaskView> {
        const task = { id, title: taskTitle(title), done: false }
        const result = await this.entityManager
            .createQueryBuilder(TaskEntity, "task")
            .insert()
            .into(TaskEntity)
            .values({ ...task, ownerUserId })
            .orIgnore()
            .returning("id")
            .execute()
        const inserted = returnedRows(result.raw, rowShape({ id: "string" }))[0]
        if (inserted === undefined) throw new TasksError({ code: TasksErrorCode.AlreadyExists })
        return { ...task, id: inserted.id }
    }

    /** Replaces both editable fields in one owner-scoped write. A concurrent deletion counts as missing. */
    async update(ownerUserId: string, id: string, title: string, done: boolean): Promise<TaskView> {
        const changes = { title: taskTitle(title), done }
        const result = await this.entityManager
            .createQueryBuilder(TaskEntity, "task")
            .update()
            .set(changes)
            .where({ id, ownerUserId })
            .returning("id, title, done")
            .execute()
        const task = returnedRows(result.raw, rowShape({ id: "string", title: "string", done: "boolean" }))[0]
        if (task === undefined) throw new TasksError({ code: TasksErrorCode.NotFound })
        return task
    }

    /** Removes one owned task. Missing tasks and tasks of other owners have the same refusal. */
    async delete(ownerUserId: string, id: string): Promise<void> {
        const result = await this.entityManager.delete(TaskEntity, { id, ownerUserId })
        if (result.affected !== 1) throw new TasksError({ code: TasksErrorCode.NotFound })
    }
}
