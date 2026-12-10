/**
 * The app declaration of a fixture: a product is one app repository whose hfs.json declares both sides, so a back-end fixture
 * declares its be side (`fields`: apps, optionalSlots, connections, reads) beside the smallest front end.
 */

/** One side of an app declaration: its apps, connections, optional slots, reads and any other declared field. */
export interface SideDeclaration {
    readonly apps?: readonly { readonly name: string; readonly kind: string; readonly contract?: string; readonly package?: string; readonly bin?: string }[]
    /** The databases hfs.json declares at its top level (`{ <name>: { schema, apps } }`); derived from `connections` when absent. */
    readonly databases?: Readonly<Record<string, { readonly schema: string; readonly apps: readonly string[] }>>
    readonly connections?: readonly { readonly name: string; readonly envPrefix: string; readonly owner?: string; readonly isolation?: string }[]
    readonly [field: string]: unknown
}

/** An app hfs.json object. */
export interface AppDeclaration {
    readonly hfs: number
    readonly kind: string
    readonly project: string
    readonly sides: Readonly<Record<string, SideDeclaration>>
    readonly [field: string]: unknown
}

const OTHER: Readonly<Record<"be" | "fe", SideDeclaration>> = { be: { apps: [{ name: "core", kind: "api" }] }, fe: { grammar: "core", apps: [{ name: "web", kind: "next" }] } }

/**
 * The app hfs.json of a fixture about `side`, beside the smallest other side.
 * @param side - The side the fixture is about.
 * @param fields - Its apps, optionalSlots, connections and reads.
 * @returns The app hfs.json object.
 */
export const appDeclaration = (side: "be" | "fe", fields: SideDeclaration): AppDeclaration => {
    const { databases, ...sideFields } = fields
    const apps = sideFields.apps ?? OTHER[side].apps ?? []
    const derived = side === "be" && sideFields.connections !== undefined
        ? Object.fromEntries(sideFields.connections.map((connection) => [connection.name, { schema: connection.name === "core" ? "public" : connection.name.replaceAll("-", "_"), apps: apps.map((app) => app.name) }]))
        : undefined
    const block = databases ?? derived
    return {
        hfs: 3,
        kind: "app",
        project: "fixture",
        ...(block !== undefined && Object.keys(block).length > 0 ? { databases: block } : {}),
        sides: { ...OTHER, [side]: { ...(side === "fe" ? { grammar: "core" } : {}), ...sideFields } },
    }
}
