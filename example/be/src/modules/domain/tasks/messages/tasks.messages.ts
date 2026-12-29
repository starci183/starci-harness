import type { MessageBundle } from "@modules/platform/i18n"

/** Localized task refusals reveal no details of other accounts. */
export const TASKS_MESSAGES: MessageBundle = {
    vi: {
        "errors.TASKS_TITLE_INVALID": "Hãy nhập tên công việc từ 1 đến 120 ký tự.",
        "errors.TASKS_PAGE_INVALID": "Hãy tải lại danh sách công việc.",
        "errors.TASKS_ALREADY_EXISTS": "Không thể tạo lại công việc này. Hãy tải lại danh sách.",
        "errors.TASKS_NOT_FOUND": "Không tìm thấy công việc này.",
    },
    en: {
        "errors.TASKS_TITLE_INVALID": "Enter a task title between 1 and 120 characters long.",
        "errors.TASKS_PAGE_INVALID": "Reload the task list.",
        "errors.TASKS_ALREADY_EXISTS": "This task cannot be created again. Reload the task list.",
        "errors.TASKS_NOT_FOUND": "Task not found.",
    },
}
