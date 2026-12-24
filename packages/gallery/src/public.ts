// What a built gallery gives to whoever opens its address (contexts/media/gallery/built-or-live.yaml): the pictures and their names, nothing else. Everything the owner reads beside a picture
// (routes, source files, samples, reviews, the options weighed, the design canvas) stays on the machine that has the repository.
import type { Loaded, LoadedShapes } from "./load.ts"
import type { Model, Screen } from "./model.ts"

const publicScreen = (screen: Screen): Screen => ({
    ...screen,
    route: null,
    designStatus: null,
    board: null,
    pending: null,
    frame: null,
    explain: null,
    doc: null,
    auditFlag: null,
    flagged: false,
    links: [],
    problems: 0,
})

/** A thing with its name and its pictures. Named field by field: a field added to the record later is left out until someone decides it is public. */
const publicShape = (thing: LoadedShapes): LoadedShapes => ({
    id: thing.id,
    kind: thing.kind,
    name: thing.name,
    title: thing.title,
    area: thing.area,
    shots: thing.shots,
    shapes: thing.shapes.map((shape) => ({ id: shape.id, title: shape.title, widths: shape.widths, loading: false, parts: [], covers: [], screen: null, select: null, at: null, data: null, state: {} })),
    status: "none",
    source: null,
    with: [],
    component: "",
    select: null,
    screen: null,
    app: null,
    at: null,
    data: null,
    layout: [],
    considered: [],
    review: null,
})

/** The model and the shapes of a built gallery, cut to pictures and names. A gallery that keeps shapes shows those alone: a screen left beside them is a design frame or a leftover. */
export function publicCut(model: Model, loaded: Loaded): { readonly model: Model; readonly shapes: readonly LoadedShapes[] } {
    const counts = Object.fromEntries(Object.keys(model.counts).map((key) => [key, 0])) as unknown as Model["counts"]
    if (loaded.shapes.length > 0) return { model: { areas: [], screens: {}, flows: model.flows, counts, pages: {} }, shapes: loaded.shapes.map(publicShape) }
    return {
        model: { ...model, screens: Object.fromEntries(Object.entries(model.screens).map(([id, screen]) => [id, publicScreen(screen)])), areas: model.areas.map((area) => ({ ...area, screens: area.screens.map(publicScreen) })) },
        shapes: [],
    }
}
