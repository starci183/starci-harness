// The sheet (`#/sheet?things=<name>,...`): all shapes of the named things on one page, 390 beside 1440, for one look at them together.
import { Cluster, EmptyNotice, Page, PaneGrid, Pane, PaneSection, Section, Stack, Text } from "@starci/grammar/core"
import type { ReactElement } from "react"
import { thingsNamed } from "../book.ts"
import { fill, labelsFor } from "../labels.ts"
import type { Labels } from "../labels.ts"
import type { LoadedShapes } from "../shape.ts"
import { data } from "./data.ts"
import { ShapeFrame } from "./Frame.tsx"

const labels: Labels = labelsFor(data.locale)

function Laid({ thing }: { readonly thing: LoadedShapes }): ReactElement {
    return (
        <Section title={thing.title} fact={fill(labels.shapeCount, { n: thing.shapes.length })} headingLevel={2}>
            <Stack gap="section">
                {thing.shapes.map((shape) => (
                    <Stack key={shape.id} gap="row">
                        <Cluster gap="inline" align="center">
                            <Text role="label.item">{shape.title}</Text>
                            <Text role="caption" tone="muted">{`${thing.name}#${shape.id}`}</Text>
                        </Cluster>
                        <div className="sg-pair">
                            {shape.widths.toReversed().map((width) => (
                                <div key={width} className={width === "390" ? "sg-pair-phone" : "sg-pair-wide"}>
                                    <ShapeFrame app={thing.app} shape={shape} width={width} labels={labels} />
                                </div>
                            ))}
                        </div>
                    </Stack>
                ))}
            </Stack>
        </Section>
    )
}

export function Sheet({ names }: { readonly names: readonly string[] }): ReactElement {
    const things = names.flatMap((name) => thingsNamed(data.shapes, name))
    return (
        <Page chrome="panes" header={{ title: labels.bookSheet }}>
            <PaneGrid label={labels.bookSheet} areas={{ base: ["main"] }} columns={{ base: ["fill"] }}>
                <Pane area="main" content="full" scroll label={labels.bookSheet}>
                    <PaneSection gap="section">
                        {things.length === 0 ? <EmptyNotice message={labels.shapeNoMatch} /> : <Stack gap="section">{things.map((thing) => <Laid key={thing.id} thing={thing} />)}</Stack>}
                    </PaneSection>
                </Pane>
            </PaneGrid>
        </Page>
    )
}
