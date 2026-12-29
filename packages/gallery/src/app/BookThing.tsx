// One thing of the book: all its shapes small and one of them large, and beside them what its review found and why it is drawn so.
import { ChevronLeftIcon, ChevronRightIcon } from "@heroicons/react/24/outline"
import { Alert, Badge, Button, Cluster, DescriptionList, Dialog, Divider, Grid, IconButton, Image, PaneHeader, PaneSection, PlainPressable, Section, Stack, Tabs, Text } from "@starci/grammar/core"
import { useEffect } from "react"
import type { ReactElement } from "react"
import { sentences, settledOf } from "../book.ts"
import { fill } from "../labels.ts"
import type { Labels } from "../labels.ts"
import type { LoadedShapes } from "../load.ts"
import { shapeShot } from "../shape.ts"
import type { Shape } from "../shape.ts"
import type { Width } from "../explain.ts"
import { cap } from "./cap.ts"
import { data } from "./data.ts"
import { NO_PICTURE, pictureOf } from "./BookWall.tsx"
import { day, stateWords, STATUS_TONE, statusWords } from "./words.ts"

const VERDICT_TONE = { open: "danger", fixed: "success", kept: "neutral" } as const

const nameOf = (width: Width, labels: Labels): string => (width === "390" ? labels.shapePhone : labels.shapeDesktop)

/** "Desktop | Phone": the width the small pictures and the large one are shown at. */
function Widths({ width, labels, onWidth }: { readonly width: Width; readonly labels: Labels; readonly onWidth: (width: Width) => void }): ReactElement {
    return (
        <Tabs
            label={labels.bookWidths}
            appearance="primary"
            selectedKey={width}
            onSelect={(key) => { onWidth(key === "390" ? "390" : "1440") }}
            items={[{ id: "1440", label: labels.bookWide }, { id: "390", label: labels.bookNarrow }]}
        />
    )
}

/** Why a shape has no picture at a width. */
const missingWords = (shape: Shape, width: Width, labels: Labels): string =>
    shape.widths.includes(width) ? fill(labels.shapeNoShot, { width }) : fill(labels.shapeWidthOnly, { width: shape.widths.join(", ") })

export interface ShapeTilesProps {
    readonly thing: LoadedShapes
    readonly width: Width
    readonly labels: Labels
    readonly onWidth: (width: Width) => void
    readonly onOpen: (shape: string) => void
}

/** Every shape of a thing at once, small: each whole in its field, with its name and where its review stands; a press opens it large. */
export function ShapeTiles({ thing, width, labels, onWidth, onOpen }: ShapeTilesProps): ReactElement {
    return (
        <>
            <PaneSection>
                <Cluster gap="row" align="center" justify="between">
                    <Widths width={width} labels={labels} onWidth={onWidth} />
                    <Text role="caption" tone="muted">{fill(labels.bookTiles, { n: thing.shapes.length })}</Text>
                </Cluster>
            </PaneSection>
            <PaneSection gap="section">
                <Grid kind="cards" columns={3} size="tile" align="start">
                    {thing.shapes.map((shape) => {
                        const file = shapeShot(shape.id, width, false)
                        const has = thing.shots.includes(file)
                        const state = stateWords(thing, shape.id, labels)
                        return (
                            <PlainPressable key={shape.id} aria-label={data.showsReviews ? `${shape.title}, ${state.label}` : shape.title} onPress={() => { onOpen(shape.id) }}>
                                <span className="sg-cover">
                                    <Stack gap="row">
                                        <Image src={has ? pictureOf(thing, file) : NO_PICTURE} alt="" ratio={width === "390" ? "3:4" : "4:3"} fit="contain" />
                                        <Stack gap="identity">
                                            <Text as="span" role="label.item">{shape.title}</Text>
                                            {has ? null : <Text as="span" role="caption" tone="muted">{missingWords(shape, width, labels)}</Text>}
                                        </Stack>
                                        {data.showsReviews ? (
                                            <Cluster gap="inline">
                                                <Badge tone={state.tone}>{state.label}</Badge>
                                            </Cluster>
                                        ) : null}
                                    </Stack>
                                </span>
                            </PlainPressable>
                        )
                    })}
                </Grid>
            </PaneSection>
        </>
    )
}

export interface ShapeViewProps {
    readonly thing: LoadedShapes
    /** The shape the address names; null closes the view. */
    readonly shape: Shape | null
    readonly width: Width
    readonly labels: Labels
    readonly onWidth: (width: Width) => void
    readonly onShape: (shape: string) => void
    readonly onClose: () => void
}

/** Stable, so it runs when a picture is first put up and not at every render after. */
const toTop = (node: HTMLElement | null): void => {
    node?.scrollIntoView({ block: "start" })
}

/**
 * One shape large over the whole window: the switch of the widths, the shape before and after (also the arrow keys), close (also Escape). A tall picture fits
 * the width and scrolls, a small one stands at its own size. The Dialog gives the focus back to the picture that was pressed.
 */
export function ShapeView({ thing, shape, width, labels, onWidth, onShape, onClose }: ShapeViewProps): ReactElement | null {
    const at = shape === null ? -1 : thing.shapes.indexOf(shape)
    const previous = at < 0 ? undefined : thing.shapes[at - 1]?.id
    const next = at < 0 ? undefined : thing.shapes[at + 1]?.id
    useEffect(() => {
        const onKey = (event: KeyboardEvent): void => {
            // the arrows of the switch move the switch
            if (event.target instanceof Element && event.target.closest("[role=tablist]") !== null) return
            const to = event.key === "ArrowLeft" ? previous : event.key === "ArrowRight" ? next : undefined
            if (to === undefined) return
            event.preventDefault()
            onShape(to)
        }
        window.addEventListener("keydown", onKey, true)
        return () => { window.removeEventListener("keydown", onKey, true) }
    }, [previous, next, onShape])
    if (shape === null) return null
    const file = shapeShot(shape.id, width, false)
    const size = thing.pictures[file]
    const state = stateWords(thing, shape.id, labels)
    const faults = (thing.review?.open ?? []).filter((finding) => finding.shape === shape.id)
    const notes = [
        ...(shape.parts.length === 0 ? [] : [fill(labels.shapeParts, { parts: shape.parts.join(", ") })]),
        ...(shape.covers.length === 0 ? [] : [fill(labels.shapeCovers, { cases: shape.covers.join(", ") })]),
    ]
    return (
        <Dialog
            size="full"
            isOpen
            onOpenChange={(isOpen) => { if (!isOpen) onClose() }}
            title={shape.title}
            closeLabel={labels.shapeShrink}
            description={
                <Cluster gap="inline" align="center">
                    {data.showsReviews ? <Badge tone={state.tone}>{state.label}</Badge> : null}
                    <Text as="span" role="caption" tone="muted">{fill(labels.bookNth, { n: at + 1, total: thing.shapes.length })}</Text>
                </Cluster>
            }
            footer={
                <Cluster gap="row" align="center">
                    <Widths width={width} labels={labels} onWidth={onWidth} />
                    <IconButton variant="border" source={ChevronLeftIcon} label={labels.bookPreviousShape} isDisabled={previous === undefined} onPress={() => { if (previous !== undefined) onShape(previous) }} />
                    <IconButton variant="border" source={ChevronRightIcon} label={labels.bookNextShape} isDisabled={next === undefined} onPress={() => { if (next !== undefined) onShape(next) }} />
                </Cluster>
            }
        >
            <Stack gap="row">
                {/* keyed by the picture: the next one starts at its top, not where the last was scrolled to */}
                <div key={file} className="sg-large" ref={toTop}>
                    {thing.shots.includes(file) ? (
                        <Image src={pictureOf(thing, file)} alt={`${shape.title}, ${nameOf(width, labels)}`} ratio="auto" fit="contain" loading="eager" {...size} />
                    ) : (
                        <Text tone="muted">{missingWords(shape, width, labels)}</Text>
                    )}
                </div>
                {faults.map((finding, index) => <Text key={index}>{fill(labels.bookOpenFault, { says: finding.says })}</Text>)}
                {notes.map((note) => <Text key={note} role="caption" tone="muted">{note}</Text>)}
            </Stack>
        </Dialog>
    )
}

export interface StepProps {
    readonly previous: string | null
    readonly next: string | null
    readonly labels: Labels
}

/** The way to the thing before and after this one in the list it was opened from. */
export function Steps({ previous, next, labels }: StepProps): ReactElement {
    return (
        <Cluster gap="inline">
            {previous === null ? null : <Button variant="border" href={previous}>{labels.shapePrevious}</Button>}
            {next === null ? null : <Button variant="border" href={next}>{labels.shapeNext}</Button>}
        </Cluster>
    )
}

/** Why the thing is drawn so: the place of each part, then the options weighed. */
function Reasons({ thing, labels }: { readonly thing: LoadedShapes; readonly labels: Labels }): ReactElement | null {
    const items = [
        ...thing.layout
            .filter((part) => part.place !== null || part.why !== null)
            .map((part) => ({ id: `part-${part.id}`, term: part.title, description: sentences([part.place === null ? null : (labels.shapePlaces[part.place] ?? part.place), part.why]) })),
        ...thing.considered.map((one, index) => ({ id: `option-${String(index)}`, term: one.chosen ? labels.shapeChosen : labels.shapeNotChosen, description: sentences([one.option, one.why]) })),
    ]
    return items.length === 0 ? null : (
        <Section title={labels.shapeRecord} headingLevel={2}>
            <DescriptionList layout="stacked" isDivided items={items} />
        </Section>
    )
}

export interface ShapeNotesProps {
    readonly thing: LoadedShapes
    readonly labels: Labels
    /** On a phone the head of the page is gone: the status and the steps stand here. */
    readonly steps: ReactElement | null
}

/** What the review found: the rounds, the open findings on top, the settled ones, then why it is drawn so. */
export function ShapeNotes({ thing, labels, steps }: ShapeNotesProps): ReactElement {
    const { review } = thing
    const titleOf = (id: string): string => thing.shapes.find((shape) => shape.id === id)?.title ?? id
    const settled = settledOf(review)
    const rounds = review === null ? labels.shapeNoReview : review.at === null ? fill(labels.bookRounds, { n: review.rounds }) : fill(labels.bookRoundsLast, { n: review.rounds, date: day(review.at, data.locale) })
    return (
        <>
            <PaneSection>
                <PaneHeader
                    title={labels.bookNotes}
                    {...(review === null && steps !== null ? {} : { description: rounds })}
                    {...(steps === null ? {} : { status: <Badge tone={STATUS_TONE[thing.status]}>{statusWords(thing, labels)}</Badge> })}
                />
            </PaneSection>
            <PaneSection gap="section">
                <Stack gap="section">
                    {thing.status === "waiting" ? <Text role="caption" tone="muted">{labels.shapeReviewWaits}</Text> : null}
                    {(review?.open ?? []).map((finding, index) => (
                        <Alert key={index} tone="negative" title={finding.says} description={sentences([titleOf(finding.shape), finding.why, finding.law])} />
                    ))}
                    {review !== null && review.findings.length === 0 ? <Text tone="muted">{labels.shapeNoFinding}</Text> : null}
                    {/* said in full: a list row cuts its second line, and why a finding was kept is what the owner reads */}
                    {settled.length === 0 ? null : (
                        <Section title={labels.bookSettled} fact={String(settled.length)} headingLevel={2}>
                            <Stack gap="row">
                                {settled.map((finding, index) => (
                                    <Stack key={`${finding.shape}:${String(index)}`} gap="row">
                                        {index === 0 ? null : <Divider />}
                                        <Stack gap="identity">
                                            <Text role="label.item">{finding.says}</Text>
                                            <Text role="caption" tone="muted">{sentences([titleOf(finding.shape), finding.why, finding.law])}</Text>
                                        </Stack>
                                        <Cluster gap="inline">
                                            <Badge tone={VERDICT_TONE[finding.verdict]}>{labels.shapeVerdicts[finding.verdict]}</Badge>
                                        </Cluster>
                                    </Stack>
                                ))}
                            </Stack>
                        </Section>
                    )}
                    <Reasons thing={thing} labels={labels} />
                    <Stack gap="identity">
                        {review === null ? null : <Text role="caption" tone="muted">{fill(labels.shapeReviewBy, { reviewer: review.reviewer, builder: review.builder })}</Text>}
                        <Text role="caption" tone="muted">{[thing.name, thing.area === null ? null : cap(thing.area), thing.at].filter((words) => words !== null).join(" · ")}</Text>
                    </Stack>
                    {steps}
                </Stack>
            </PaneSection>
        </>
    )
}
