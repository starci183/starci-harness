"use client"

import { useTranslations } from "next-intl"
import { useSession } from "@/hooks/auth"
import { useTaskForm } from "@/hooks/rhf"
import { useTaskCommands } from "@/hooks/tasks"
import { useTaskEditor } from "@/hooks/zustand/taskEditor"
import { TaskEditorOverlayBase } from "./component"

/** Sends a validated title to the selected operation and keeps the draft after a refused write. */
export const TaskEditorOverlay = () => {
    const t = useTranslations("app.tasks")
    const session = useSession()
    const { editor, close } = useTaskEditor()
    const { createTask, updateTask, pending } = useTaskCommands()
    const task = editor?.kind === "edit" ? editor.task : undefined
    const form = useTaskForm(task?.title ?? "")
    if (session.status !== "signed-in" || editor === undefined || editor.kind === "delete") return null

    const dismiss = () => {
        if (useTaskEditor.getState().editor !== editor) return
        form.reset()
        close()
    }
    const submit = form.handleSubmit(async ({ title }) => {
        const saved = task === undefined ? await createTask(title) : await updateTask({ ...task, title })
        if (saved === true) dismiss()
    })
    return (
        <TaskEditorOverlayBase
            props={{
                title: task === undefined ? t("create") : t("renameTask"),
                nameLabel: t("name"),
                cancelLabel: t("cancel"),
                submitLabel: task === undefined ? t("add") : t("save"),
                value: form.watch("title"),
                error: form.formState.errors.title?.message,
                pending,
            }}
            on={{
                openChange: (open) => {
                    if (!open) dismiss()
                },
                change: (title) => form.setValue("title", title, { shouldValidate: form.formState.isSubmitted }),
                submit: () => void submit(),
            }}
        />
    )
}
