import { Button, Dialog, Form, Input } from "@starci/grammar/common"

interface TaskEditorContent {
    readonly title: string
    readonly nameLabel: string
    readonly cancelLabel: string
    readonly submitLabel: string
    readonly value: string
    readonly error: string | undefined
    readonly pending: boolean
}

interface TaskEditorActions {
    readonly openChange: (open: boolean) => void
    readonly change: (title: string) => void
    readonly submit: () => void
}

/** The draft, its first validation error and the actions shared by new and renamed tasks. */
export interface TaskEditorOverlayBaseProps {
    readonly props: TaskEditorContent
    readonly on: TaskEditorActions
}

/** The single title field submits from Enter or from the same form's footer button. */
export const TaskEditorOverlayBase = (props: TaskEditorOverlayBaseProps) => (
    <Dialog
        isOpen
        onOpenChange={props.on.openChange}
        title={props.props.title}
        footer={(close) => (
            <>
                <Button onPress={close}>{props.props.cancelLabel}</Button>
                <Button type="submit" form="task-editor-form" variant="primary" isPending={props.props.pending}>
                    {props.props.submitLabel}
                </Button>
            </>
        )}
    >
        <Form
            id="task-editor-form"
            label={props.props.title}
            validationBehavior="aria"
            isPending={props.props.pending}
            onSubmit={props.on.submit}
        >
            <Input
                id="task-title"
                name="title"
                label={props.props.nameLabel}
                value={props.props.value}
                onValueChange={props.on.change}
                isInvalid={props.props.error !== undefined}
                errorMessage={props.props.error}
                isReadOnly={props.props.pending}
                isRequired
                autoFocus
            />
        </Form>
    </Dialog>
)
