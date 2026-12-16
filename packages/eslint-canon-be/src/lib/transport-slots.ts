/**
 * The transport slots of the HFS manifest, in one place.
 *
 * A slot id is manifest vocabulary, not a path: every rule that judges "a transport file" asks this instead of spelling
 * the ids itself. A cli command is no transport: it is an action runner of the cli feature root (slot `be.cli`). The
 * webhook and realtime kinds hold their doors in slots of their own (`be.feature.webhooks.http`, `be.feature.realtime.graphql`, `be.feature.realtime.websocket`, `be.feature.realtime.sse`): a provider webhook and a
 * push channel are doors like any other and answer to the door laws (default deny, bounded input, no envelope).
 */

/** The slots of the feature kinds that are doors but are not an api's `transport/<protocol>/` folders. */
export const KIND_DOOR_SLOTS: readonly string[] = Object.freeze(["be.feature.webhooks.http", "be.feature.realtime.graphql", "be.feature.realtime.websocket", "be.feature.realtime.sse"])

/**
 * True for a slot that holds transport code (`be.transport.<protocol>` and the door slots of the webhook and realtime kinds).
 *
 * @param {string | null} slot - A slot id from `hfs.slotOf`.
 * @returns {boolean} Whether files of that slot are transport files.
 */
export const isTransportSlot = (slot: unknown): boolean => typeof slot === "string" && (slot.startsWith("be.transport.") || KIND_DOOR_SLOTS.includes(slot))

/** HTTP-serving transports a `server` app may declare in `hfs.json`. */
const HTTP_TRANSPORTS: readonly string[] = Object.freeze(["http", "graphql"])

/**
 * True for an app that serves HTTP doors: any `api` app, or a `server` app whose declared `transports` include `"http"` or `"graphql"`.
 */
export const isHttpServingApp = (app: { readonly kind: string; readonly transports?: readonly string[] }): boolean =>
    app.kind === "api" || (app.kind === "server" && Array.isArray(app.transports) && app.transports.some((transport) => HTTP_TRANSPORTS.includes(transport)))

/**
 * True for a back end whose HTTP-serving apps (`api`, or `server` declaring `http`/`graphql`) all declare `contract: "rest"` (hfs.json, BE-TRANSPORT-1):
 * its controllers are its default doors, so the rules that ask a REST route for GraphQL's evidence (a door reason, a declared operation table) do not judge it.
 */
export const servesRest = (apps: ReadonlyArray<{ readonly kind: string; readonly contract?: string; readonly transports?: readonly string[] }>): boolean => {
    const apis = apps.filter(isHttpServingApp)
    return apis.length > 0 && apis.every((app) => app.contract === "rest")
}
