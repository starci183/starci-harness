// The book of shapes (contexts/media/shape/shots.yaml): a menu that is the filter, the wall of the place chosen, and one thing with its pictures and its notes. Every place, thing
// and shape has its own address: `#/shapes/<kind>s/<Name>/<shape>`.
import {
    ArrowsRightLeftIcon,
    CheckCircleIcon,
    ChevronDoubleLeftIcon,
    ChevronDoubleRightIcon,
    ChevronLeftIcon,
    ClockIcon,
    CubeIcon,
    DocumentIcon,
    EllipsisHorizontalIcon,
    ExclamationTriangleIcon,
    EyeIcon,
    MagnifyingGlassIcon,
    PhotoIcon,
    RectangleStackIcon,
    Squares2X2Icon,
    UserIcon,
    ViewColumnsIcon,
    WindowIcon,
} from "@heroicons/react/24/outline"
import { Avatar, Badge, BottomNav, Cluster, IconButton, Page, Pane, PaneGrid, PaneSection, PlainPressable, SearchField, Sidebar, Text, TopBar, WorkspaceShell } from "@starci/grammar/core"
import type { BottomNavProps, IconSource, SidebarGroup, SidebarItem } from "@starci/grammar/core"
import { useRef, useState } from "react"
import type { ReactElement } from "react"
import { addressOf, BOOK_STATUSES, bottomPlaces, countsOf, defaultPlace, groupsIn, readAddress, takenAtOf, walkOf } from "../book.ts"
import type { Place } from "../book.ts"
import { fill, labelsFor } from "../labels.ts"
import type { Labels } from "../labels.ts"
import type { Width } from "../explain.ts"
import type { ShapeKind, ShapeStatus } from "../shape.ts"
import { BookFlows, BookWall } from "./BookWall.tsx"
import { ShapeNotes, ShapeTiles, ShapeView, Steps } from "./BookThing.tsx"
import { cap } from "./cap.ts"
import { data } from "./data.ts"
import { PHONE_QUERY, useMedia } from "./media.ts"
import { day, STATUS_TONE, statusWords } from "./words.ts"

const { model, shapes, showsReviews } = data
const labels: Labels = labelsFor(data.locale)
const counts = countsOf(shapes)
const takenAt = takenAtOf(shapes)
const START = defaultPlace(shapes)

const KIND_ICONS: Readonly<Record<ShapeKind, IconSource>> = { page: DocumentIcon, block: CubeIcon, overlay: WindowIcon, layout: Squares2X2Icon }
const STATUS_ICONS: Readonly<Record<ShapeStatus, IconSource>> = { open: ExclamationTriangleIcon, owner: UserIcon, stale: ClockIcon, waiting: EllipsisHorizontalIcon, none: EyeIcon, reviewed: CheckCircleIcon }

const hrefOf = (address: string): string => `#/shapes${address === "" ? "" : `/${address}`}`
const item = (place: Place, label: string, source: IconSource): SidebarItem => ({ id: addressOf(place), label, source, href: hrefOf(addressOf(place)) })

const kindItems: readonly SidebarItem[] = counts.kinds.map(([kind, n]) => ({ ...item({ type: "kind", kind }, labels.shapeKinds[kind], KIND_ICONS[kind]), badge: n }))
const statusItems: readonly SidebarItem[] = showsReviews
    ? BOOK_STATUSES.filter((status) => status !== "waiting" || counts.statuses.waiting > 0).map((status) => ({
          ...item({ type: "status", status }, labels.shapeStatuses[status], STATUS_ICONS[status]),
          ...(counts.statuses[status] === 0 ? {} : { badge: counts.statuses[status] }),
          ...(status === "open" ? { badgeTone: "danger" as const } : {}),
      }))
    : []
const areaItems: readonly SidebarItem[] = counts.areas.map((area) => item({ type: "area", area }, cap(area), RectangleStackIcon))
// the flow map and the screens keep their place when the app has them; a gallery with screens too draws them in their own view
const otherItems: readonly SidebarItem[] = [
    ...(model.flows.length === 0 ? [] : [{ id: "flows", label: labels.flows, source: ArrowsRightLeftIcon, href: model.counts.total === 0 ? hrefOf("flows") : "#/flows" }]),
    ...(model.counts.total === 0 ? [] : [{ id: "screens", label: labels.screens, source: PhotoIcon, href: "#/" }]),
]
const groups: readonly SidebarGroup[] = [
    { id: "kinds", items: kindItems },
    { id: "review", label: labels.bookReview, items: statusItems },
    { id: "areas", label: labels.bookAreas, items: areaItems },
    { id: "also", label: labels.bookAlso, items: otherItems },
].filter((group) => group.items.length > 0)

/** The bar of a phone: the first three kinds and what still has faults, the rest behind "more". */
function bottomBar(selectedKey: string, onAction: () => void): ReactElement | null {
    const places = bottomPlaces(
        [...kindItems.slice(0, 3), ...statusItems.filter((one) => one.id === "status/open")],
        groups.flatMap((group) => group.items),
    )
    if (places === null) return null
    const bare = (one: SidebarItem): BottomNavProps["items"][number] => ({ id: one.id, label: one.label, source: one.source ?? ViewColumnsIcon, ...(one.href === undefined ? {} : { href: one.href }) })
    const rest = groups.flatMap((group) => {
        const items = group.items.filter((one) => places.more.includes(one))
        return items.length === 0 ? [] : [{ ...group, items }]
    })
    return (
        <BottomNav
            items={places.items.map(bare)}
            selectedKey={selectedKey}
            onAction={onAction}
            {...(rest.length === 0 ? {} : { more: { label: labels.bookMore, source: EllipsisHorizontalIcon, closeLabel: labels.bookClose, groups: rest } })}
        />
    )
}

const COLLAPSED_KEY = "starci-gallery:menu-collapsed"

const storedCollapsed = (): boolean => {
    try {
        return window.localStorage.getItem(COLLAPSED_KEY) === "1"
    } catch {
        return false
    }
}

const placeTitle = (place: Place): string => {
    if (place.type === "kind") return labels.shapeKinds[place.kind]
    if (place.type === "status") return labels.shapeStatuses[place.status]
    return place.type === "area" ? cap(place.area) : labels.flows
}

/** The line under the name of a place: how many things and how many shapes it holds. */
const placeFacts = (place: Place, things: readonly { readonly shapes: readonly unknown[] }[]): string => {
    const n = things.length
    const held = fill(place.type === "kind" ? labels.shapeKindCount[place.kind] : labels.shapeThingCount, { n })
    return `${held}, ${fill(labels.shapeCount, { n: things.reduce((sum, thing) => sum + thing.shapes.length, 0) })}`
}

export function Book({ address }: { readonly address: string }): ReactElement {
    const phone = useMedia(PHONE_QUERY)
    const asked = readAddress(address)
    const thing = asked.thing === null ? null : (shapes.find((one) => one.id === asked.thing) ?? null)
    // a public gallery has no place of reviews, whatever the address says
    const named = asked.place?.type === "status" && !showsReviews ? null : asked.place
    const [opened, setOpened] = useState<Place>(named ?? (thing === null ? START : { type: "kind", kind: thing.kind }))
    if (thing === null && addressOf(named ?? START) !== addressOf(opened)) setOpened(named ?? START)
    const place: Place = thing === null ? (named ?? START) : opened
    const walk = thing === null ? [] : walkOf(shapes, place, thing.id)
    const at = thing === null ? -1 : walk.findIndex((one) => one.id === thing.id)
    const stepTo = (index: number): string | null => {
        const found = walk[index]
        return at < 0 || found === undefined ? null : hrefOf(found.id)
    }
    const selected = thing === null ? addressOf(place) : walk.some((one) => one.kind !== thing.kind) || place.type !== "kind" ? addressOf(place) : `${thing.kind}s`

    // what was typed belongs to the address it was typed at: a new address starts clean
    const [search, setSearch] = useState({ address, text: "", isOpen: false })
    const { text: query, isOpen: isSearching } = search.address === address ? search : { text: "", isOpen: false }
    const type = (text: string): void => { setSearch({ address, text, isOpen: true }) }
    const reset = (): void => {
        setSearch({ address, text: "", isOpen: false })
    }
    const isFound = query.trim() !== ""

    const [collapsed, setCollapsed] = useState(storedCollapsed)
    const collapse = (next: boolean): void => {
        setCollapsed(next)
        try {
            window.localStorage.setItem(COLLAPSED_KEY, next ? "1" : "0")
        } catch {
            // storage is blocked: the choice lasts until the page closes
        }
    }

    const [chosenWidth, setWidth] = useState<Width | null>(null)
    const width = chosenWidth ?? (phone ? "390" : "1440")

    // a shape walked to or closed takes the place of the address before it, so "back" leaves the thing and never opens a picture again
    const replace = (next: string): void => {
        window.location.replace(hrefOf(next))
    }
    const go = (next: string): void => {
        window.location.hash = hrefOf(next)
    }
    // whether the large picture was opened from the page under it: closing it then steps back to that page instead of adding to the history
    const isOpenedHere = useRef(false)
    const enlarge = (next: string): void => {
        isOpenedHere.current = true
        go(next)
    }
    const shrink = (next: string): void => {
        if (isOpenedHere.current) window.history.back()
        else replace(next)
        isOpenedHere.current = false
    }
    const open = (id: string): void => {
        reset()
        go(id)
    }
    const shown = thing !== null && !isFound ? thing : null
    const found = shown === null ? groupsIn(shapes, place, query) : []
    const title = shown !== null ? shown.title : isFound ? labels.bookResults : placeTitle(place)
    const shape = shown?.shapes.find((one) => one.id === asked.shape) ?? null
    const tiles = shown === null ? null : <ShapeTiles thing={shown} width={width} labels={labels} onWidth={setWidth} onOpen={(id) => { enlarge(`${shown.id}/${id}`) }} />
    const steps = shown === null ? null : <Steps previous={stepTo(at - 1)} next={stepTo(at + 1)} labels={labels} />

    const field = <SearchField label={labels.bookSearch} isLabelHidden placeholder={labels.bookSearch} value={query} onValueChange={type} onClear={reset} clearLabel={labels.clear} />
    const mark = <Avatar name={data.app} shape="square" isDecorative />
    const header = phone ? (
        <TopBar
            brand={
                <Cluster gap="inline" align="center" wrap={false}>
                    {shown === null ? mark : <IconButton source={ChevronLeftIcon} label={labels.bookBack} href={hrefOf(addressOf(place))} />}
                    <Text role="title.section" overflow="truncate">{title}</Text>
                </Cluster>
            }
            actions={<IconButton source={MagnifyingGlassIcon} label={labels.bookSearch} onPress={() => { setSearch({ address, text: query, isOpen: !isSearching }) }} />}
            {...(isSearching ? { subnavigation: field, subnavigationLabel: labels.bookSearch } : {})}
        />
    ) : (
        <TopBar
            startInset="sidebar"
            brand={
                <PlainPressable onPress={() => { reset(); go("") }}>
                    <Cluster gap="inline" align="center" justify="start" wrap={false}>
                        {mark}
                        <Text role="label.item">{fill(labels.title, { app: data.app })}</Text>
                    </Cluster>
                </PlainPressable>
            }
            search={{ wide: field }}
            {...(takenAt === null ? {} : { actions: <Text role="caption" tone="muted">{fill(labels.bookTakenAt, { at: day(takenAt, data.locale, true) })}</Text> })}
        />
    )

    const bar = bottomBar(selected, reset)
    const compact: { readonly compactNavigation: ReactElement; readonly compactNavigationLabel: string } | { readonly compactNavigation?: undefined } =
        bar === null ? {} : { compactNavigation: bar, compactNavigationLabel: labels.bookMenu }
    return (
        <WorkspaceShell
            viewport="fixed"
            navigationLabel={labels.bookMenu}
            navigationVisibility="wide"
            mainLandmark="caller"
            header={header}
            navigation={<Sidebar label={labels.bookMenu} collapseLabel={labels.bookCollapse} expandLabel={labels.bookExpand} toggleSource={collapsed ? ChevronDoubleRightIcon : ChevronDoubleLeftIcon} isCollapsed={collapsed} onCollapsedChange={collapse} selectedKey={selected} onAction={reset} groups={groups} />}
            {...compact}
            primary={
                shown === null ? (
                    <Page key={`${addressOf(place)}:${String(isFound)}`} chrome="panes" headerCollapse="narrow" header={{ title, ...(isFound || place.type === "flows" ? {} : { description: placeFacts(place, found.flatMap((group) => group.things)) }) }}>
                        <PaneGrid label={title} areas={{ base: ["main"] }} columns={{ base: ["fill"] }}>
                            <Pane area="main" content="full" scroll label={title}>
                                {place.type === "flows" && !isFound ? <BookFlows flows={model.flows} things={shapes} labels={labels} onOpen={open} /> : <BookWall groups={found} labels={labels} onOpen={open} onReset={() => { reset(); if (!isFound) go("") }} />}
                            </Pane>
                        </PaneGrid>
                    </Page>
                ) : (
                    <Page
                        key={shown.id}
                        chrome="panes"
                        headerCollapse="narrow"
                        header={{ title, actions: steps, ...(showsReviews ? { status: <Badge tone={STATUS_TONE[shown.status]}>{statusWords(shown, labels)}</Badge> } : {}) }}
                    >
                        {showsReviews ? (
                            <PaneGrid label={title} areas={{ base: ["main", "side"], wide: ["main side"] }} columns={{ base: ["fill"], wide: ["fill", "wide"] }}>
                                <Pane area="main" content="full" scroll label={labels.bookPictures}>
                                    {tiles}
                                </Pane>
                                <Pane area="side" content="full" scroll label={labels.bookNotes}>
                                    <ShapeNotes thing={shown} labels={labels} steps={phone ? steps : null} />
                                </Pane>
                            </PaneGrid>
                        ) : (
                            <PaneGrid label={title} areas={{ base: ["main"] }} columns={{ base: ["fill"] }}>
                                <Pane area="main" content="full" scroll label={labels.bookPictures}>
                                    {tiles}
                                    {phone ? <PaneSection>{steps}</PaneSection> : null}
                                </Pane>
                            </PaneGrid>
                        )}
                    </Page>
                )
            }
            {...(shown === null ? {} : { floatingLayer: <ShapeView thing={shown} shape={shape} width={width} labels={labels} onWidth={setWidth} onShape={(id) => { replace(`${shown.id}/${id}`) }} onClose={() => { shrink(shown.id) }} /> })}
        />
    )
}
