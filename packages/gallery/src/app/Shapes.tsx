// The shapes view (`#/shapes/<kind>s/<Name>`, PROJECT-GALLERY-11): one thing at a time, every shape as its picture with what it is made of. Loading is no shape, so no skeleton is here.
import { ListBox, SearchField, Section, Text } from "@starci/grammar/core"
import { useMemo, useState } from "react"
import type { ReactElement } from "react"
import type { Width } from "../explain.ts"
import { fill } from "../labels.ts"
import type { Labels } from "../labels.ts"
import type { LoadedShapes } from "../load.ts"
import { SHAPE_KINDS, shapeShot } from "../shape.ts"
import type { Shape } from "../shape.ts"

export interface ShapeTreeProps {
    readonly things: readonly LoadedShapes[]
    readonly labels: Labels
    readonly selected: string | null
    readonly onSelect: (id: string) => void
}

/** The things that have shapes, kind by kind, narrowed by the search. */
export function ShapeTree({ things, labels, selected, onSelect }: ShapeTreeProps): ReactElement {
    const [query, setQuery] = useState("")
    const sections = useMemo(() => {
        const needle = query.trim().toLowerCase()
        return SHAPE_KINDS.map((kind) => ({
            id: `kind:${kind}`,
            label: labels.shapeKinds[kind],
            items: things
                .filter((thing) => thing.kind === kind && (needle === "" || thing.name.toLowerCase().includes(needle) || thing.title.toLowerCase().includes(needle)))
                .map((thing) => ({ id: thing.id, label: thing.title, description: `${thing.name} · ${fill(labels.shapeCount, { n: thing.shapes.length })}`, descriptionLines: 1 as const, size: "sm" as const })),
        })).filter((section) => section.items.length > 0)
    }, [things, labels, query])
    return (
        <div className="sg-tree-body">
            <SearchField label={labels.search} isLabelHidden placeholder={labels.search} value={query} onValueChange={setQuery} onClear={() => { setQuery("") }} clearLabel={labels.clear} />
            <ListBox
                label={labels.shapesView}
                sections={sections}
                size="sm"
                selectionMode="single"
                selectionIndicator="none"
                selectedIds={selected === null ? [] : [selected]}
                onSelectionChange={(ids) => { const next = ids[0]; if (next !== undefined) onSelect(next) }}
                emptyContent={<Text tone="muted">{labels.noScreens}</Text>}
            />
        </div>
    )
}

const base = (): string => import.meta.env.BASE_URL

interface PictureProps {
    readonly thing: LoadedShapes
    readonly shape: Shape
    readonly width: Width
    readonly labels: Labels
}

function Picture({ thing, shape, width, labels }: PictureProps): ReactElement {
    const file = shapeShot(shape.id, width, false)
    return (
        <figure className="sg-shape-shot">
            {thing.shots.includes(file) ? <img src={`${base()}__shapes/${thing.id}/${file}`} alt={shape.title} loading="lazy" /> : <Text tone="muted">{fill(labels.shapeNoShot, { width })}</Text>}
        </figure>
    )
}

export interface ShapesProps {
    readonly thing: LoadedShapes
    readonly width: Width
    readonly labels: Labels
}

/** Every shape of one thing at one width. */
export function Shapes({ thing, width, labels }: ShapesProps): ReactElement {
    return (
        <div className="sg-shapes" data-width={width}>
            {thing.shapes.map((shape) => (
                <div key={shape.id} className="sg-shape">
                    <Section
                        title={shape.title}
                        headingLevel={2}
                    >
                        <Text role="caption" tone="muted">{[fill(labels.shapeParts, { parts: shape.parts.join(", ") }), ...(shape.covers.length === 0 ? [] : [fill(labels.shapeCovers, { cases: shape.covers.join(", ") })])].join(" · ")}</Text>
                        {shape.widths.includes(width) ? (
                            <Picture thing={thing} shape={shape} width={width} labels={labels} />
                        ) : (
                            <Text tone="muted">{fill(labels.shapeWidthOnly, { width: shape.widths.join(", ") })}</Text>
                        )}
                    </Section>
                </div>
            ))}
        </div>
    )
}
