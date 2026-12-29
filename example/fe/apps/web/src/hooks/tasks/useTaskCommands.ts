import { useTranslations } from "next-intl"
import { useRef, useState } from "react"
import { useMutateCreateTaskSwr, useMutateUpdateTaskSwr, useMutateDeleteTaskSwr, useQueryTasksSwr } from "@/hooks/swr"
import { useTaskEditor } from "@/hooks/zustand/taskEditor"
import { useGraphQLWithToast } from "@/modules/toast"
import type { Task } from "@/modules/types"

type Write = () => ReturnType<ReturnType<typeof useGraphQLWithToast>>

interface Commands {
    readonly read: ReturnType<typeof useQueryTasksSwr>
    readonly pending: boolean
    readonly pendingTaskId: string | undefined
    readonly createTask: (title: string) => Promise<boolean | undefined>
    readonly updateTask: (task: Task) => Promise<boolean | undefined>
    readonly deleteTask: (id: string) => Promise<boolean | undefined>
}

/** Serializes a submission through the toast runner and refreshes only the viewer's task pages on success. */
export const useTaskCommands = (watch: boolean = false): Commands => {
    const t = useTranslations("app.tasks")
    const run = useGraphQLWithToast()
    const read = useQueryTasksSwr(watch)
    const create = useMutateCreateTaskSwr()
    const update = useMutateUpdateTaskSwr()
    const remove = useMutateDeleteTaskSwr()
    const [pendingTaskId, setPendingTaskId] = useState<string>()
    const active = useRef(false)
    const draft = useTaskEditor((state) => state.editor)
    const submit = async (id: string, action: Write): Promise<boolean | undefined> => {
        if (active.current) return undefined
        active.current = true
        setPendingTaskId(id)
        try {
            const response = await action()
            if (!response.success) return undefined
            await read.refresh()
            return true
        } finally {
            setPendingTaskId(undefined)
            active.current = false
        }
    }
    return {
        read,
        pending: pendingTaskId !== undefined,
        pendingTaskId,
        createTask: (title) => {
            if (draft?.kind !== "create") return Promise.resolve(undefined)
            const { id } = draft
            return submit(id, () =>
                run(() => create.trigger({ id, title }), {
                    successMessage: t("created"),
                    errorMessage: t("createFailed"),
                }),
            )
        },
        updateTask: ({ id, title, done }) =>
            submit(id, () =>
                run(() => update.trigger({ id, title, done }), {
                    successMessage: t("updated"),
                    errorMessage: t("updateFailed"),
                }),
            ),
        deleteTask: (id) =>
            submit(id, () =>
                run(() => remove.trigger({ id }), { successMessage: t("deleted"), errorMessage: t("deleteFailed") }),
            ),
    }
}
