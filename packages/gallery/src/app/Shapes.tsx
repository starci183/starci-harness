// The shapes view (contexts/media/shape/what-is.yaml). `#/shapes` is the wall: every page, block, layout and overlay as its picture with where its review stands. `#/shapes/<kind>s/<Name>` is one of
// them: every shape at 1440 with 390 beside it, then what the review found and why it is built so. Loading is no shape, so no skeleton is here.
import { Accordion, Alert, Badge, Button, DescriptionList, EmptyNotice, Image, MediaGrid, Page, PageToolbar, SearchField, Section, Select, Text } from "@starci/grammar/core"
import type { ReactElement } from "react"
import { SHOT_WIDTHS } from "../explain.ts"
import type { Width } from "../explain.ts"
import { data } from "./data.ts"
import { fill } from "../labels.ts"
import type { Labels } from "../labels.ts"
import type { LoadedShapes } from "../load.ts"
import type { Flow } from "../explain.ts"
import { SHAPE_KINDS, shapeShot } from "../shape.ts"
import type { Shape, ShapeFinding, ShapeKind, ShapeStatus } from "../shape.ts"
import { cap } from "./cap.ts"

const base = (): string => import.meta.env.BASE_URL
const pictureOf = (thing: LoadedShapes, file: string): string => `${base()}__shapes/${thing.id}/${file}`
/** The picture a thing is known by: its first shape at 1440, else the first one there is. */
const coverOf = (thing: LoadedShapes): string | null => {
    const file = thing.shots.find((shot) => shot.endsWith(".1440.png")) ?? thing.shots[0]
    return file === undefined ? null : pictureOf(thing, file)
}

const STATUS_TONE = { none: "neutral", waiting: "neutral", owner: "danger", open: "danger", stale: "warning", reviewed: "success" } as const
/** The order a coordinator reads them: what the owner must answer, what is wrong, what is to be looked at again, what waits, what nobody looked at, what is done. */
const STATUSES: readonly ShapeStatus[] = ["owner", "open", "stale", "waiting", "none", "reviewed"]
const openOf = (thing: LoadedShapes): readonly ShapeFinding[] => thing.review?.open ?? []
const statusWords = (thing: LoadedShapes, labels: Labels): string => (thing.status === "open" ? fill(labels.shapeOpenCount, { n: openOf(thing).length }) : labels.shapeStatuses[thing.status])
/** Where the review stands, on a picture; a public gallery says nothing of reviews. */
const badgeOf = (thing: LoadedShapes, labels: Labels) => (data.isPublic ? {} : { badge: { label: statusWords(thing, labels), tone: STATUS_TONE[thing.status] } })

/** A 404 or an error page: nobody comes to the wall for it, so it stands last. */
const isSystem = (thing: LoadedShapes): boolean => /NotFound|Error/u.test(thing.name)

/** What narrows the wall; the app holds it, so the wall is as it was after a look at one thing. */
export interface WallFilter {
    readonly kind: ShapeKind
    readonly query: string
    readonly status: ShapeStatus | null
    readonly area: string | null
}

export const wallStart = (things: readonly LoadedShapes[]): WallFilter => ({ kind: things.some((thing) => thing.kind === "page") ? "page" : (things[0]?.kind ?? "page"), query: "", status: null, area: null })

/** The kinds as a reader looks for them: the page first, then what stands on it. */
const KINDS: readonly ShapeKind[] = ["page", ...SHAPE_KINDS.filter((kind) => kind !== "page")]

/** The things the wall shows, in the order it shows them; "previous" and "next" of one thing walk the same list. */
export function wallThings(things: readonly LoadedShapes[], filter: WallFilter): readonly LoadedShapes[] {
    const needle = filter.query.trim().toLowerCase()
    return things
        .filter((thing) => thing.kind === filter.kind && (filter.status === null || thing.status === filter.status) && (filter.area === null || thing.area === filter.area))
        .filter((thing) => needle === "" || thing.name.toLowerCase().includes(needle) || thing.title.toLowerCase().includes(needle))
        .sort((one, other) => Number(isSystem(one)) - Number(isSystem(other)) || (one.area ?? "").localeCompare(other.area ?? "") || one.title.localeCompare(other.title))
}

export interface ShapeWallProps {
    readonly things: readonly LoadedShapes[]
    readonly labels: Labels
    readonly title: string
    readonly filter: WallFilter
    readonly onFilter: (next: WallFilter) => void
    readonly onOpen: (id: string) => void
}

/** Every thing of one kind as its picture. */
export function ShapeWall({ things, labels, title, filter, onFilter, onOpen }: ShapeWallProps): ReactElement {
    const shown = wallThings(things, filter)
    const change = (next: Partial<WallFilter>): void => { onFilter({ ...filter, ...next }) }
    const areas = [...new Set(things.filter((thing) => thing.kind === filter.kind).flatMap((thing) => (thing.area === null ? [] : [thing.area])))].sort()
    const statuses = STATUSES.map((status) => ({ status, n: things.filter((thing) => thing.status === status).length })).filter((one) => one.n > 0)
    return (
        <Page
            measure="full"
            header={{
                title,
                description: labels.shapeIntro,
                meta: data.isPublic ? undefined : statuses.map(({ status, n }) => `${labels.shapeStatuses[status]}: ${String(n)}`).join(" · "),
                tabs: [
                    {
                        label: labels.shapesView,
                        selectedKey: filter.kind,
                        onSelect: (key) => { change({ kind: key as ShapeKind, area: null }) },
                        items: KINDS.flatMap((kind) => {
                            const count = things.filter((thing) => thing.kind === kind).length
                            return count === 0 ? [] : [{ id: kind, label: labels.shapeKinds[kind], count }]
                        }),
                    },
                ],
                toolbar: (
                    <PageToolbar
                        label={labels.search}
                        search={<SearchField label={labels.search} isLabelHidden placeholder={labels.search} value={filter.query} onValueChange={(query) => { change({ query }) }} onClear={() => { change({ query: "" }) }} clearLabel={labels.clear} />}
                        filters={
                            <>
                {data.isPublic ? null : <Select
                    label={labels.shapeStatusFilter}
                    isLabelHidden
                    appearance="pill"
                    value={filter.status ?? "any"}
                    onValueChange={(value) => { change({ status: STATUSES.find((status) => status === value) ?? null }) }}
                    options={[{ id: "any", label: labels.shapeAnyStatus }, ...statuses.map(({ status }) => ({ id: status, label: labels.shapeStatuses[status] }))]}
                />}
                {areas.length < 2 ? null : (
                    <Select
                        label={labels.shapeAreaFilter}
                        isLabelHidden
                        appearance="pill"
                        value={filter.area ?? "any"}
                        onValueChange={(value) => { change({ area: value === "any" ? null : value }) }}
                        options={[{ id: "any", label: labels.shapeAnyArea }, ...areas.map((area) => ({ id: area, label: cap(area) }))]}
                    />
                )}
                            </>
                        }
                    />
                ),
            }}
        >
            <div className="sg-wall" data-kind={filter.kind}>
                <MediaGrid
                    label={labels.shapeKinds[filter.kind]}
                    onOpen={onOpen}
                    items={shown.map((thing) => ({
                        id: thing.id,
                        kind: "image" as const,
                        name: thing.title,
                        src: coverOf(thing),
                        meta: [...(thing.area === null ? [] : [cap(thing.area)]), fill(labels.shapeCount, { n: thing.shapes.length })].join(" · "),
                        ...badgeOf(thing, labels),
                    }))}
                    empty={<EmptyNotice message={labels.shapeNoMatch} actionLabel={labels.shapeClear} actionVariant="border" onAction={() => { onFilter({ ...wallStart(things), kind: filter.kind }) }} />}
                />
            </div>
        </Page>
    )
}

interface PictureProps {
    readonly thing: LoadedShapes
    readonly shape: Shape
    readonly width: Width
    readonly labels: Labels
}

/** One picture of a shape at its own proportions; pressing it opens it at full size. */
function Picture({ thing, shape, width, labels }: PictureProps): ReactElement {
    const file = shapeShot(shape.id, width, false)
    const name = width === "390" ? labels.shapePhone : labels.shapeDesktop
    return (
        <div className="sg-shape-shot" data-width={width}>
            {thing.shots.includes(file) ? (
                <Image src={pictureOf(thing, file)} alt={`${shape.title}, ${name}`} ratio="auto" fit="contain" loading="lazy" caption={name} zoom={{ openLabel: labels.shapeEnlarge, closeLabel: labels.shapeShrink }} />
            ) : (
                <Text tone="muted">{fill(labels.shapeNoShot, { width })}</Text>
            )}
        </div>
    )
}

const VERDICT_TONE = { open: "danger", fixed: "success", kept: "neutral" } as const

/** Why the thing is built so, folded: the place of each part, the options weighed, what the reviews found. Each closed row says its answer. */
function Decisions({ thing, labels }: { readonly thing: LoadedShapes; readonly labels: Labels }): ReactElement | null {
    const { review, considered, layout } = thing
    const titleOf = (id: string): string => thing.shapes.find((shape) => shape.id === id)?.title ?? id
    const placed = layout.filter((part) => part.place !== null || part.why !== null)
    const items = [
        ...(review === null
            ? []
            : [
                  {
                      id: "review",
                      title: labels.shapeFindings,
                      summary: review.findings.length === 0 ? labels.shapeNoFinding : fill(labels.shapeFindingsSummary, { n: review.findings.length, rounds: review.rounds }),
                      content: (
                          <div className="sg-findings">
                              <Text role="caption" tone="muted">{fill(labels.shapeReviewBy, { reviewer: review.reviewer, builder: review.builder, n: review.rounds })}</Text>
                              {review.findings.map((finding, index) => (
                                  <div key={`${finding.shape}:${String(index)}`} className="sg-finding">
                                      <Badge tone={VERDICT_TONE[finding.verdict]}>{labels.shapeVerdicts[finding.verdict]}</Badge>
                                      <Text>{`${titleOf(finding.shape)}: ${finding.says}${finding.law === null ? "" : ` (${finding.law})`}`}</Text>
                                      {finding.why === null ? null : <Text role="caption" tone="muted">{finding.why}</Text>}
                                  </div>
                              ))}
                          </div>
                      ),
                  },
              ]),
        ...(placed.length === 0
            ? []
            : [
                  {
                      id: "layout",
                      title: labels.shapeLayout,
                      summary: fill(labels.shapeLayoutSummary, { total: placed.length, open: placed.filter((part) => part.place === "open").length }),
                      content: (
                          <DescriptionList
                              isDivided
                              items={placed.map((part) => ({
                                  id: part.id,
                                  term: part.title,
                                  description: [part.place === null ? null : (labels.shapePlaces[part.place] ?? part.place), part.why].filter((words) => words !== null).join(". "),
                              }))}
                          />
                      ),
                  },
              ]),
        ...(considered.length === 0
            ? []
            : [
                  {
                      id: "considered",
                      title: labels.shapeConsidered,
                      summary: considered.find((one) => one.chosen)?.option ?? fill("{n}", { n: considered.length }),
                      content: <DescriptionList isDivided items={considered.map((one, index) => ({ id: String(index), term: one.chosen ? labels.shapeChosen : labels.shapeNotChosen, description: one.why === "" ? one.option : `${one.option}. ${one.why}` }))} />,
                  },
              ]),
    ]
    return items.length === 0 ? null : (
        <Section title={labels.shapeRecord} headingLevel={2}>
            <Accordion label={labels.shapeRecord} allowsMultipleExpanded items={items} />
        </Section>
    )
}

export interface ShapeThingProps {
    readonly thing: LoadedShapes
    readonly things: readonly LoadedShapes[]
    readonly labels: Labels
    readonly hrefOf: (id: string) => string
}

/** One thing: what is wrong with it, every shape at both widths, then why it is so. */
export function ShapeThing({ thing, things, labels, hrefOf }: ShapeThingProps): ReactElement {
    const at = things.findIndex((one) => one.id === thing.id)
    const previous = things[at - 1]
    const next = at < 0 ? undefined : things[at + 1]
    const open = openOf(thing)
    return (
        <Page
            measure="full"
            header={{
                breadcrumbs: { label: labels.shapesView, items: [{ id: "wall", label: labels.shapeKinds[thing.kind], href: hrefOf("") }, { id: thing.id, label: thing.title }] },
                title: thing.title,
                status: data.isPublic ? undefined : <Badge tone={STATUS_TONE[thing.status]}>{statusWords(thing, labels)}</Badge>,
                meta: data.isPublic ? cap(thing.area ?? labels.shapeKinds[thing.kind]) : [thing.name, ...(thing.at === null ? [] : [thing.at])].join(" · "),
                actions: (
                    <>
                        {previous === undefined ? null : <Button variant="border" href={hrefOf(previous.id)}>{labels.shapePrevious}</Button>}
                        {next === undefined ? null : <Button variant="border" href={hrefOf(next.id)}>{labels.shapeNext}</Button>}
                    </>
                ),
            }}
        >
            {open.map((finding, index) => (
                <Alert key={index} tone="negative" title={finding.says} {...(finding.law === null ? {} : { description: finding.law })} />
            ))}
            {thing.shapes.map((shape) => {
                const missing = SHOT_WIDTHS.filter((width) => !shape.widths.includes(width))
                return (
                    <Section key={shape.id} title={shape.title} headingLevel={2} {...(shape.parts.length === 0 ? {} : { description: fill(labels.shapeParts, { parts: shape.parts.join(", ") }) })}>
                        <div className="sg-shape-shots" data-kind={thing.kind} data-widths={shape.widths.length}>
                            {shape.widths.map((width) => <Picture key={width} thing={thing} shape={shape} width={width} labels={labels} />)}
                        </div>
                        {shape.covers.length === 0 && missing.length === 0 ? null : (
                            <Text role="caption" tone="muted">
                                {[...(shape.covers.length === 0 ? [] : [fill(labels.shapeCovers, { cases: shape.covers.join(", ") })]), ...(missing.length === 0 ? [] : [fill(labels.shapeWidthOnly, { width: shape.widths.join(", ") })])].join(" · ")}
                            </Text>
                        )}
                    </Section>
                )
            })}
            <Decisions thing={thing} labels={labels} />
        </Page>
    )
}

/** The named flows of `flows.json` as their pages in order, each its picture. */
export function ShapeFlows({ flows, things, labels, onOpen }: { readonly flows: readonly Flow[]; readonly things: readonly LoadedShapes[]; readonly labels: Labels; readonly onOpen: (id: string) => void }): ReactElement {
    return (
        <Page measure="full" header={{ title: labels.flows }}>
            {flows.length === 0 ? <EmptyNotice message={labels.noFlows} /> : null}
            {flows.map((flow) => {
                const steps = flow.screens.flatMap((id) => things.filter((thing) => thing.id === id))
                return steps.length === 0 ? null : (
                    <Section key={flow.name} title={cap(flow.name)} headingLevel={2}>
                        <div className="sg-wall" data-kind="page">
                            <MediaGrid
                                label={flow.name}
                                onOpen={onOpen}
                                items={steps.map((thing, index) => ({ id: thing.id, kind: "image" as const, name: `${String(index + 1)}. ${thing.title}`, src: coverOf(thing), ...badgeOf(thing, labels) }))}
                                empty={null}
                            />
                        </div>
                    </Section>
                )
            })}
        </Page>
    )
}
