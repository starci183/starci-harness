import { Badge, CoreGrammarRoot, Heading, IconButton, Tabs, Text, Tooltip } from "@starci/grammar/core"
import { lazy, Suspense, useState } from "react"
import type { ComponentProps, ReactElement } from "react"
import { data } from "./data.ts"
import { fill, labelsFor } from "../labels.ts"
import type { Labels } from "../labels.ts"
import { ExplainPanel } from "./ExplainPanel.tsx"
import { useNarrow } from "./media.ts"
import { statusLabel, TONE } from "./status.ts"
import { useRoute } from "./route.ts"
import type { Pane } from "./route.ts"
import { COMPARE_VIEWS, effectiveView } from "../views.ts"
import { Book } from "./Book.tsx"
import { Sheet } from "./Sheet.tsx"
import { States } from "./States.tsx"
import { Legend } from "./Legend.tsx"
import { Tree } from "./Tree.tsx"
import { CompareModes, Viewer, ViewSwitches } from "./Viewer.tsx"

type TabsProps = Extract<ComponentProps<typeof Tabs>, { readonly appearance: "primary" }>

// the flow map brings a graph library the book of shapes never draws
const FlowMap = lazy(async () => ({ default: (await import("./FlowMap.tsx")).FlowMap }))

const { model, devUrl, shapes } = data
const labels: Labels = labelsFor(data.locale)
const IS_ONLY_SHAPES = model.counts.total === 0 && shapes.length > 0

/** "67 màn · 41 khớp · 26 chưa code": the screens, how many match and how many have no shot; the other counts only when there are some. They add up: total = khớp + lệch + cũ + đã code chưa ghi duyệt + chưa code. */
function summary(): string {
    const { counts } = model
    return [
        fill(labels.counts, { total: counts.total }),
        fill(labels.countsMatches, { n: counts.matches }),
        ...(counts.differs > 0 ? [fill(labels.countsDiffers, { n: counts.differs })] : []),
        ...(counts.stale > 0 ? [fill(labels.countsStale, { n: counts.stale })] : []),
        ...(counts.unrecorded > 0 ? [fill(labels.countsUnrecorded, { n: counts.unrecorded })] : []),
        fill(labels.countsNotCoded, { n: counts.notCoded }),
    ].join(" · ")
}

/** The views of the screens: the shapes only when the app keeps them. */
function viewTabs(): TabsProps["items"] {
    const screens = { id: "screens", label: labels.screens }
    const flows = { id: "flows", label: labels.flows }
    return shapes.length === 0 ? [screens, flows] : [screens, { id: "shapes", label: labels.shapesView }, flows]
}

const PANEL_KEY = "starci-gallery:explain-open"

/** Whether the explanation panel is open: remembered per viewer, open when storage is blocked or empty. */
function storedOpen(): boolean {
    try {
        return window.localStorage.getItem(PANEL_KEY) !== "0"
    } catch {
        return true
    }
}

export function App(): ReactElement {
    const [explainOpen, setExplainOpen] = useState(storedOpen)
    const toggleExplain = (): void => {
        const next = !explainOpen
        setExplainOpen(next)
        try {
            window.localStorage.setItem(PANEL_KEY, next ? "1" : "0")
        } catch {
            // storage is blocked: the choice lasts until the page closes
        }
    }
    const [route, go] = useRoute()
    const narrow = useNarrow()
    const [pane, setPane] = useState<Pane>("design")
    const screen = route.screen === null ? null : (model.screens[route.screen] ?? null)
    const hasDesign = screen?.frame?.widths.includes(route.width) ?? false
    const hasShot = screen?.shots.includes(route.width) ?? false
    const view = effectiveView(route.view, hasDesign, hasShot)
    const open = (id: string): void => {
        go({ screen: id, flows: false, shapes: null })
    }
    // a gallery whose screens all became shapes has no view of screens (contexts/media/shape/from-screens.yaml): the book is all of it
    if (route.sheet !== null) {
        return (
            <CoreGrammarRoot>
                <Sheet names={route.sheet} />
            </CoreGrammarRoot>
        )
    }
    if (route.shapes !== null || IS_ONLY_SHAPES) {
        return (
            <CoreGrammarRoot>
                <Book address={route.shapes ?? (route.flows ? "flows" : "")} />
            </CoreGrammarRoot>
        )
    }
    return (
        <CoreGrammarRoot>
            <div className="sg-shell" data-explain={explainOpen ? "open" : "closed"}>
                <header className="sg-top">
                    <div className="sg-brand">
                        <div className="sg-title">
                            <Heading level={1}>{fill(labels.title, { app: data.app })}</Heading>
                            <Text role="caption" tabular>
                                {model.counts.hidden > 0 ? `${summary()} · ${fill(labels.hidden, { n: model.counts.hidden })}` : summary()}
                            </Text>
                        </div>
                        <Legend labels={labels} />
                    </div>
                    <Tabs
                        appearance="primary"
                        label={labels.view}
                        selectedKey={route.flows ? "flows" : "screens"}
                        onSelect={(key) => {
                            go({ flows: key === "flows", shapes: key === "shapes" ? "" : null, screen: key === "screens" ? route.screen : null })
                        }}
                        items={viewTabs()}
                    />
                    {screen !== null && !route.flows ? <ViewSwitches labels={labels} width={route.width} view={view} hasDesign={hasDesign} hasShot={hasShot} showView={!narrow} onChange={go} /> : null}
                    {screen !== null && !route.flows && !narrow ? (
                        <Tooltip
                            content={explainOpen ? labels.hideExplain : labels.showExplain}
                            trigger={<IconButton glyph="panel-end" variant="border" label={explainOpen ? labels.hideExplain : labels.showExplain} isActive={explainOpen} aria-expanded={explainOpen} onPress={toggleExplain} />}
                        />
                    ) : null}
                </header>
                <nav className="sg-tree" aria-label={labels.screens}>
                    <Tree model={model} labels={labels} selected={route.screen} onSelect={open} />
                </nav>
                <main className="sg-main">
                    {route.flows ? <Suspense><FlowMap model={model} labels={labels} onOpen={open} /></Suspense> : null}
                    {!route.flows && screen !== null ? (
                        <>
                            <States screen={screen} model={model} labels={labels} onOpen={open} />
                            {(!narrow && COMPARE_VIEWS.includes(view)) || (narrow && pane === "compare" && hasDesign && hasShot) ? (
                                <CompareModes
                                    labels={labels}
                                    view={COMPARE_VIEWS.includes(view) ? view : "slider"}
                                    onChange={(next) => {
                                        go({ view: next })
                                    }}
                                />
                            ) : null}
                            {hasDesign && hasShot ? null : (
                                <div className="sg-reason">
                                    <Text role="body" tone="muted">
                                        {hasDesign ? labels.reasonNoShot : labels.reasonNoDesign}
                                    </Text>
                                    </div>
                            )}
                            {narrow ? (
                                <div className="sg-reason">
                                    <Badge isDot tone={TONE[screen.status]}>
                                        {statusLabel(labels, screen.status, screen.designStatus, screen.pending)}
                                    </Badge>
                                </div>
                            ) : null}
                            {narrow ? (
                                <Tabs
                                    appearance="primary"
                                    label={labels.pane}
                                    selectedKey={pane}
                                    onSelect={(key) => {
                                        setPane(key as Pane)
                                    }}
                                    items={[
                                        { id: "design", label: labels.paneDesign, isDisabled: !hasDesign },
                                        { id: "shot", label: labels.paneShot, isDisabled: !hasShot },
                                        { id: "compare", label: labels.viewCompare, isDisabled: !(hasDesign && hasShot) },
                                        { id: "explain", label: labels.explain },
                                    ]}
                                />
                            ) : null}
                            {narrow && pane === "explain" ? (
                                <div className="sg-explain-narrow">
                                    <ExplainPanel screen={screen} labels={labels} devUrl={devUrl} />
                                </div>
                            ) : (
                                <Viewer screen={screen} model={model} labels={labels} width={route.width} view={view} pane={narrow ? (pane === "explain" ? "design" : pane) : null} onOpen={open} />
                            )}
                        </>
                    ) : null}
                    {!route.flows && screen === null ? <Text tone="muted">{model.counts.total === 0 ? labels.empty : labels.screens}</Text> : null}
                </main>
                {!route.flows && screen !== null && explainOpen && !narrow ? (
                    <aside className="sg-explain" aria-label={labels.explain}>
                        <ExplainPanel screen={screen} labels={labels} devUrl={devUrl} />
                    </aside>
                ) : null}
            </div>
        </CoreGrammarRoot>
    )
}
