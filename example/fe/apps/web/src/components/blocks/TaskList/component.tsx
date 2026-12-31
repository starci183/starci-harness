import { Button, EmptyNotice, Section, type ListRowData } from "@starci/grammar/common"
import { SlotView } from "@/components/composites/SlotView"
import type { DataSlot, SlotLabels, Task } from "@/modules/types"

interface TaskItem {
    readonly task: Task
    readonly menuLabel: string
    readonly statusLabel: string
    readonly toggleLabel: string
    readonly pending: boolean
}

interface TaskListContent {
    readonly tasks: DataSlot<ReadonlyArray<TaskItem>>
    readonly title: string
    readonly slotLabels: SlotLabels
    readonly createLabel: string
    readonly renameLabel: string
    readonly deleteLabel: string
    readonly hasMore: boolean
    readonly loadingMore: boolean
    readonly moreLabel: string
    readonly moreError: string | undefined
}

interface TaskListActions {
    readonly retry: () => void
    readonly more: () => void
    readonly create: () => void
    readonly rename: (task: Task) => void
    readonly remove: (task: Task) => void
    readonly toggle: (task: Task) => void
}

/** Holds the resolved task rows and the actions available on the reader's own list. */
export interface TaskListBaseProps {
    readonly props: TaskListContent
    readonly on: TaskListActions
}

const TASKS_PLACEHOLDER: ReadonlyArray<TaskItem> = []

const rowOf = (item: TaskItem, { props, on }: TaskListBaseProps): ListRowData => ({
    id: item.task.id,
    title: item.task.title,
    description: item.statusLabel,
    actionPlacement: "end",
    action: { label: item.toggleLabel, isPending: item.pending, press: () => on.toggle(item.task) },
    menu: {
        label: item.menuLabel,
        entries: [
            { id: "rename", label: props.renameLabel, onAction: () => on.rename(item.task) },
            { id: "delete", label: props.deleteLabel, tone: "danger", onAction: () => on.remove(item.task) },
        ],
    },
})

const nextPage = ({ props, on }: TaskListBaseProps) => {
    if (!props.hasMore) return null
    if (props.moreError !== undefined) {
        return (
            <EmptyNotice
                isError
                message={props.moreError}
                actionLabel={props.slotLabels.retry}
                actionVariant="border"
                isActionPending={props.loadingMore}
                onAction={on.more}
            />
        )
    }
    return (
        <Button variant="border" onPress={on.more} isPending={props.loadingMore}>
            {props.moreLabel}
        </Button>
    )
}

/** Keeps previously loaded tasks on screen when the next page fails. */
export const TaskListBase = (props: TaskListBaseProps) => (
    <SlotView
        slot={props.props.tasks}
        placeholder={TASKS_PLACEHOLDER}
        title={props.props.title}
        labels={props.props.slotLabels}
        emptyAction={{ label: props.props.createLabel, onPress: props.on.create }}
        onRetry={props.on.retry}
        render={(items, isLoading) => (
            <>
                <Section
                    title={props.props.title}
                    kind="list"
                    isLoading={isLoading}
                    items={items.map((item) => rowOf(item, props))}
                    empty={null}
                    action={
                        <Button variant="border" onPress={props.on.create}>
                            {props.props.createLabel}
                        </Button>
                    }
                />
                {nextPage(props)}
            </>
        )}
    />
)
