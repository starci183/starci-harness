import { AlertDialog, type ActOutcome } from "@starci/grammar/common"

interface TaskDeleteContent {
    readonly title: string
    readonly description: string
    readonly cancelLabel: string
    readonly confirmLabel: string
}

interface TaskDeleteActions {
    readonly openChange: (open: boolean) => void
    readonly confirm: () => Promise<ActOutcome>
}

/** The question identifies a single task and waits for the operation's actual outcome. */
export interface TaskDeleteOverlayBaseProps {
    readonly props: TaskDeleteContent
    readonly on: TaskDeleteActions
}

/** The safe choice receives focus first and a press outside never confirms deletion. */
export const TaskDeleteOverlayBase = (props: TaskDeleteOverlayBaseProps) => (
    <AlertDialog
        isOpen
        tone="negative"
        title={props.props.title}
        description={props.props.description}
        cancelLabel={props.props.cancelLabel}
        confirmLabel={props.props.confirmLabel}
        onOpenChange={props.on.openChange}
        onConfirm={props.on.confirm}
    />
)
