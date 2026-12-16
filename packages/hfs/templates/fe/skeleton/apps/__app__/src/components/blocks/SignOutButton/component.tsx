import { Button, Text } from "@starci/grammar/common"

/** Copy and pending state rendered by the sign-out control. */
export interface SignOutButtonContent {
    readonly principal: string
    readonly label: string
    readonly pending: boolean
}

/** Actions emitted by the sign-out control. */
export interface SignOutButtonActions {
    readonly press: () => void
}

/** Copy, state and action supplied by the connected sign-out block. */
export interface SignOutButtonBaseProps {
    readonly props: SignOutButtonContent
    readonly on: SignOutButtonActions
}

/** Draws the signed-in reader and the sign-out control without reading navigation, copy or session state. */
export const SignOutButtonBase = (props: SignOutButtonBaseProps) => (
    <>
        <Text>{props.props.principal}</Text>
        <Button isPending={props.props.pending} onPress={props.on.press}>
            {props.props.label}
        </Button>
    </>
)
