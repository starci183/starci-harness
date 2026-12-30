// What a built gallery gives to whoever opens its address (contexts/media/gallery/built-or-live.yaml): the pictures and their names. Everything the owner reads beside a picture
// (routes, source files, explanations, the design canvas) stays on the machine that has the repository.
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

/** The model of a built gallery, cut to pictures and names. */
export function publicCut(model: Model): Model {
    return { ...model, screens: Object.fromEntries(Object.entries(model.screens).map(([id, screen]) => [id, publicScreen(screen)])), areas: model.areas.map((area) => ({ ...area, screens: area.screens.map(publicScreen) })) }
}
