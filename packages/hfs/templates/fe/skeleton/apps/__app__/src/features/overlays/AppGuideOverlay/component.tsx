import { Button, Dialog, Text } from "@starci/grammar/common"

/** Copy and local open state rendered by the guide overlay. */
export interface AppGuideOverlayContent {
    readonly isOpen: boolean
    readonly triggerLabel: string
    readonly title: string
    readonly description: string
    readonly closeLabel: string
}

/** Actions emitted by the guide overlay. */
export interface AppGuideOverlayActions {
    readonly openChange: (isOpen: boolean) => void
}

/** The guide's copy, local open state and action supplied by the connected overlay. */
export type AppGuideOverlayBaseProps = {
    readonly props: AppGuideOverlayContent
    readonly on: AppGuideOverlayActions
}

/** A keyboard-accessible grammar dialog whose trigger and dismiss actions update the same local state. */
export const AppGuideOverlayBase = (props: AppGuideOverlayBaseProps) => (
    <Dialog
        isOpen={props.props.isOpen}
        onOpenChange={props.on.openChange}
        title={props.props.title}
        closeLabel={props.props.closeLabel}
        trigger={<Button>{props.props.triggerLabel}</Button>}
    >
        <Text>{props.props.description}</Text>
    </Dialog>
)
