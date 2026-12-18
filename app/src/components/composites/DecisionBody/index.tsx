import { Markdown, Stack, Text } from "@starci/grammar/core"

/** Input of DecisionBody. */
export interface DecisionBodyProps {
    readonly label: string
    readonly paragraphs: readonly string[]
    readonly isLoading?: boolean
}

/** Composite: a decision's body, paragraph by paragraph; each paragraph rests as a text line while the inbox loads. */
export const DecisionBody = (props: DecisionBodyProps) =>
    props.isLoading === true ? (
        <Stack gap="row">
            {props.paragraphs.map((paragraph, index) => (
                <Text key={index} as="p" isLoading>
                    {paragraph}
                </Text>
            ))}
        </Stack>
    ) : (
        <Markdown source={props.paragraphs.join("\n\n")} ariaLabel={props.label} />
    )
