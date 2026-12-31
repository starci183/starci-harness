import { Children, isValidElement, type ReactNode } from "react"

/** How many fields share a row once the grid's own width holds them. */
export type FormGridColumns = 1 | 2

/** The step between two fields: a form's own, or the tighter one inside a repeated row. */
export type FormGridGap = "section" | "row"

export type FormGridProps = {
    /** The fields, in reading order; they fill the rows left to right. */
    readonly children: ReactNode
    /** Fields per row at a wide container; below it every row is one column. Default 2. */
    readonly columns?: FormGridColumns
    /**
     * The distance from field to field, on both axes: `section` (default, 32), or `row` (16) for the fields of ONE repeated row under its own
     * name (each scene of a video, each line of a price list), so the name stands nearer its own fields than the row before it.
     */
    readonly gap?: FormGridGap
    /**
     * `above` (default). `beside`: names in one column, their controls in the next, 8 apart, for a short list of keys or facts a reader copies or corrects; one field per row. Every field in the grid
     * obeys, also one that stands beside a command of its own.
     */
    readonly labels?: "above" | "beside"
}

/**
 * Use when the fields of a form share a line; not for cards or figures: `Grid`.
 *
 * The form column layout. Fields fill rows of `columns`; every row is a grid of four tracks (label, control, description,
 * error) that each field takes as a subgrid, so the controls of one row stand on one line whether or not a neighbour
 * carries a description, an error or a two-line label. The columns come from a container query on the grid itself, never
 * from the viewport, so a form in a narrow owner (drawer, rail, dialog) stays one column.
 */
export const FormGrid = ({ children, columns: asked = 2, gap = "section", labels = "above" }: FormGridProps) => {
    const columns = labels === "beside" ? 1 : asked
    const fields = Children.toArray(children)
    const rows: ReactNode[][] = []
    const isFull = (field: ReactNode) => isValidElement<{ readonly span?: string }>(field) && field.props.span === "full"
    let current: ReactNode[] = []
    for (const field of fields) {
        if (isFull(field)) {
            if (current.length > 0) rows.push(current)
            current = []
            rows.push([field])
        } else {
            current.push(field)
            if (current.length === columns) {
                rows.push(current)
                current = []
            }
        }
    }
    if (current.length > 0) rows.push(current)
    return (
        <div
            data-tier="frame"
            data-component="FormGrid"
            data-grammar-form-grid-columns={String(columns)}
            data-grammar-form-grid-gap={gap}
            {...(labels === "beside" ? { "data-grammar-form-grid-labels": "beside" } : {})}
            className="starci-core-form-grid"
        >
            {rows.map((row) => (
                <div
                    key={row.map((field) => (isValidElement(field) ? String(field.key) : "")).join("|")}
                    className="starci-core-form-grid-row"
                    data-grammar-form-grid-row="true"
                    {...(row.length === 1 && isFull(row[0]) ? { "data-grammar-form-grid-full": "true" } : {})}
                >
                    {row}
                </div>
            ))}
        </div>
    )
}
