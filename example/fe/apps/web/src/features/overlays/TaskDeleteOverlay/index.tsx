"use client"

import type { ActOutcome } from "@starci/grammar/common"
import { useTranslations } from "next-intl"
import { useSession } from "@/hooks/auth"
import { useTaskCommands } from "@/hooks/tasks"
import { useTaskEditor } from "@/hooks/zustand/taskEditor"
import { TaskDeleteOverlayBase } from "./component"

/** Confirms only the named task. A refusal leaves the question open for a retry. */
export const TaskDeleteOverlay = () => {
    const t = useTranslations("app.tasks")
    const session = useSession()
    const { editor, close } = useTaskEditor()
    const { deleteTask } = useTaskCommands()
    if (session.status !== "signed-in" || editor?.kind !== "delete") return null

    const confirm = async (): Promise<ActOutcome> => {
        const deleted = await deleteTask(editor.task.id)
        return deleted === true ? "done" : "refused"
    }
    return (
        <TaskDeleteOverlayBase
            props={{
                title: t("deleteTitle"),
                description: t("deleteDescription", { title: editor.task.title }),
                cancelLabel: t("cancel"),
                confirmLabel: t("delete"),
            }}
            on={{
                confirm,
                openChange: (open) => {
                    if (!open && useTaskEditor.getState().editor === editor) close()
                },
            }}
        />
    )
}
