import { Secret } from "@modules/platform/config"
import { dataSourceToken } from "@modules/platform/database"

/** What a wiring proof hands the compiled root: public options and the infrastructure doubles. */
export interface WiringProof {
    readonly options: Readonly<Record<string, unknown>>
    readonly overrides: ReadonlyArray<{ readonly token: unknown; readonly value: unknown }>
}

/** Public fixture options and the database double for compiling the real CLI AppModule without network access. */
export const buildWiringProof = (): WiringProof => ({
    options: {
        monitor: { app: "fixture", env: "test", version: "unversioned", commit: "unknown" },
        connections: [
            {
                name: "core",
                provider: "postgres",
                url: new Secret("postgresql://core_app@127.0.0.1:5432/postgres"),
                schema: "public",
            },
        ],
    },
    overrides: [{ token: dataSourceToken("core"), value: { manager: {}, driver: {} } }],
})
