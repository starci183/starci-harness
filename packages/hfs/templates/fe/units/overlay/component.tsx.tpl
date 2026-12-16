import { {{grammarImports}} } from "@starci/grammar/common"

/** Copy and open state rendered by {{Name}}. */
export interface {{Name}}Content {
    readonly isOpen: boolean
    readonly triggerLabel: string
    readonly title: string
{{labelMembers}}    readonly cancelLabel: string
    readonly submitLabel: string
}

/** Actions emitted by {{Name}}. */
export interface {{Name}}Actions {
    readonly openChange: (isOpen: boolean) => void
{{submitMember}}}

/** The copy, the open state and the actions the connected {{Name}} supplies; atoms only. */
export interface {{Name}}BaseProps {
    readonly props: {{Name}}Content
    readonly on: {{Name}}Actions
}

/** {{doc}} */
export const {{Name}}Base = (props: {{Name}}BaseProps) => (
    <{{shell}}
        isOpen={props.props.isOpen}
        onOpenChange={props.on.openChange}
        title={props.props.title}
{{shellAttributes}}        trigger={<Button>{props.props.triggerLabel}</Button>}
{{footer}}    >
{{body}}
    </{{shell}}>
)
