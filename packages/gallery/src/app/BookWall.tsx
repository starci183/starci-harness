// The wall of one place of the book: every thing of it as its cover, drawn live, with where its review stands.
import { Badge, Cluster, EmptyNotice, Grid, PaneSection, PlainPressable, Section, Stack, Text } from "@starci/grammar/core"
import type { ReactElement } from "react"
import type { KindGroup } from "../book.ts"
import type { Flow } from "../explain.ts"
import { fill } from "../labels.ts"
import type { Labels } from "../labels.ts"
import type { LoadedShapes } from "../shape.ts"
import { cap } from "./cap.ts"
import { data } from "./data.ts"
import { ShapeFrame } from "./Frame.tsx"
import { PHONE_QUERY, useMedia } from "./media.ts"
import { STATUS_TONE, statusWords } from "./words.ts"

interface CoverProps {
    readonly thing: LoadedShapes
    readonly name: string
    readonly labels: Labels
    readonly onOpen: (id: string) => void
}

/** One thing: its first shape drawn whole in a 4:3 field, then its name, its area and number of shapes, and the badge of its review. */
function Cover({ thing, name, labels, onOpen }: CoverProps): ReactElement {
    // the thing is known by its first shape that can be drawn
    const first = thing.shapes.find((shape) => shape.broken === null) ?? thing.shapes[0]
    const facts = [...(thing.area === null ? [] : [cap(thing.area)]), fill(labels.shapeCount, { n: thing.shapes.length })].join(", ")
    return (
        <PlainPressable aria-label={data.showsReviews ? `${name}, ${statusWords(thing, labels)}` : name} onPress={() => { onOpen(thing.id) }}>
            <span className="sg-cover">
                <Stack gap="row">
                    {first === undefined ? null : <ShapeFrame app={thing.app} shape={first} width={first.widths[0] ?? "1440"} field="4:3" labels={labels} />}
                    <Stack gap="identity">
                        <Text as="span" role="label.item">{name}</Text>
                        <Text as="span" role="caption" tone="muted">{facts}</Text>
                    </Stack>
                    {data.showsReviews ? (
                        <Cluster gap="inline">
                            <Badge tone={STATUS_TONE[thing.status]}>{statusWords(thing, labels)}</Badge>
                        </Cluster>
                    ) : null}
                </Stack>
            </span>
        </PlainPressable>
    )
}

export interface BookWallProps {
    readonly groups: readonly KindGroup[]
    readonly labels: Labels
    readonly onOpen: (id: string) => void
    /** What the empty wall offers to do. */
    readonly onReset: () => void
}

/** Every thing of a place; more than one kind stands under its own heading. */
export function BookWall({ groups, labels, onOpen, onReset }: BookWallProps): ReactElement {
    // one to a row on a phone: large enough to read, and no more in the window than may live at once
    const isPhone = useMedia(PHONE_QUERY)
    if (groups.length === 0) {
        return (
            <PaneSection>
                <EmptyNotice message={labels.shapeNoMatch} actionLabel={labels.shapeClear} actionVariant="border" onAction={onReset} />
            </PaneSection>
        )
    }
    return (
        <>
            {groups.map((group) => {
                const grid = (
                    <Grid kind="cards" columns={3} size={isPhone ? "card" : "tile"} align="start">
                        {group.things.map((thing) => <Cover key={thing.id} thing={thing} name={thing.title} labels={labels} onOpen={onOpen} />)}
                    </Grid>
                )
                return (
                    <PaneSection key={group.kind}>
                        {groups.length === 1 ? grid : <Section title={labels.shapeKinds[group.kind]} headingLevel={2}>{grid}</Section>}
                    </PaneSection>
                )
            })}
        </>
    )
}

export interface BookFlowsProps {
    readonly flows: readonly Flow[]
    readonly things: readonly LoadedShapes[]
    readonly labels: Labels
    readonly onOpen: (id: string) => void
}

/** The named flows of `flows.json` as their pages in order, each its cover. */
export function BookFlows({ flows, things, labels, onOpen }: BookFlowsProps): ReactElement {
    const isPhone = useMedia(PHONE_QUERY)
    if (flows.length === 0) {
        return (
            <PaneSection>
                <EmptyNotice message={labels.noFlows} />
            </PaneSection>
        )
    }
    return (
        <>
            {flows.map((flow) => {
                const steps = flow.screens.flatMap((id) => things.filter((thing) => thing.id === id))
                return steps.length === 0 ? null : (
                    <PaneSection key={flow.name}>
                        <Section title={cap(flow.name)} headingLevel={2}>
                            <Grid kind="cards" columns={3} size={isPhone ? "card" : "tile"} align="start">
                                {steps.map((thing, index) => <Cover key={thing.id} thing={thing} name={`${String(index + 1)}. ${thing.title}`} labels={labels} onOpen={onOpen} />)}
                            </Grid>
                        </Section>
                    </PaneSection>
                )
            })}
        </>
    )
}
