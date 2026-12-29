import { zodResolver } from "@hookform/resolvers/zod"
import { useTranslations } from "next-intl"
import { useMemo } from "react"
import { useForm, type UseFormReturn } from "react-hook-form"
import { z } from "zod"
import { INPUT_BOUNDS, inputBoundsIssues } from "@/modules/api"

interface TaskValues {
    readonly title: string
}

/** Both create and edit trim the title before checking the limits emitted by the API. */
export const useTaskForm = (initialTitle: string): UseFormReturn<TaskValues> => {
    const t = useTranslations("app.tasks")
    const schema = useMemo(
        () =>
            z.object({ title: z.string().trim().min(1, t("invalidTitle")) }).superRefine((values, context) => {
                for (const issue of inputBoundsIssues(INPUT_BOUNDS.CreateTaskInput, values)) {
                    if (issue.kind === "maxLength" && Array.from(values.title).length <= issue.bound) continue
                    context.addIssue({ code: "custom", path: [...issue.path], message: t("invalidTitle") })
                }
            }),
        [t],
    )
    return useForm<TaskValues>({ resolver: zodResolver(schema), values: { title: initialTitle } })
}
