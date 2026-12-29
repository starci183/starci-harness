"use client"

import { useTranslations } from "next-intl"
import { useSession } from "@/hooks/auth"
import { mapSlot, useSlotLabels } from "@/hooks/slot"
import { useTasks } from "@/hooks/tasks"
import { useTaskEditor } from "@/hooks/zustand/taskEditor"
import type { Task } from "@/modules/types"
import { TaskListBase } from "./component"

/** Connects the viewer's task read to row commands. The sign-in form owns the page while the session is unknown. */
export const TaskList = () => {
    const session = useSession()
    const t = useTranslations("app.tasks")
    const slotLabels = useSlotLabels()
    const read = useTasks()
    const editor = useTaskEditor()
    if (session.status !== "signed-in") return null
    const tasks = mapSlot(read.tasks, (items) =>
        items.map((task) => ({
            task,
            menuLabel: t("menu", { title: task.title }),
            statusLabel: task.done ? t("done") : t("open"),
            toggleLabel: task.done ? t("reopen") : t("complete"),
            pending: task.id === read.pendingTaskId,
        })),
    )
    const toggle = (task: Task): void => {
        void read.updateTask({ ...task, done: !task.done })
    }
    return (
        <TaskListBase
            props={{
                tasks,
                title: t("title"),
                slotLabels: slotLabels(t("empty")),
                createLabel: t("create"),
                renameLabel: t("rename"),
                deleteLabel: t("delete"),
                hasMore: read.hasMore,
                loadingMore: read.loadingMore,
                moreLabel: t("more"),
                moreError: read.moreFailed ? t("moreFailed") : undefined,
            }}
            on={{
                retry: read.retry,
                more: read.loadMore,
                create: editor.openCreate,
                rename: editor.openEdit,
                remove: editor.openDelete,
                toggle,
            }}
        />
    )
}
