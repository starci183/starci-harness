// The typed surface of the @starci/hfs entries the CLI loads; shared runtime contracts come from the package.

declare module "@starci/hfs" {
    import type { Orchestrate } from "@starci/hfs/runtime/scripts/api/node/plan.mjs"

    /** One heavy command of a dev verb: it goes through the one door (shared/heavy), without a shell, and its outcome comes back as the spawn seam's result with how the run ended. */
    export type HeavyCommandRun = (request: { readonly kind: "install" | "build" | "test"; readonly label: string; readonly cwd: string; readonly argv: readonly string[]; readonly env: NodeJS.ProcessEnv }) => Promise<{ readonly status: number | null; readonly stdout: string; readonly stderr: string; readonly error?: Error }>

    /** What `main` reads, writes to and where it runs; the rest of its seams are test doubles the CLI never passes. */
    export function residentInstall(root: string): string | null
    export function residentCheck(root: string, gate: string, files: string[], tracked: string[]): Promise<{ checked: number; findings: unknown[]; expanded: string[]; reasons: string[] }>
    interface HfsIo {
        readonly resident?: ((gate: string, files: string[], tracked: string[]) => Promise<Awaited<ReturnType<typeof residentCheck>> | undefined>) | undefined
        readonly cwd: string
        /** The CLI that runs @starci/hfs: its version is the starci-harness an app is judged and scaffolded at. */
        readonly harness: { readonly version: string }
        /** Replaces the process stdin of a verb that reads one (`secret set`): the value it returns stays in memory. */
        readonly stdin?: (() => string) | undefined
        /** The harness .config/secret.env's age identity, the last place `secret` looks: its path, and its reader (read only when needed). */
        readonly hostIdentity?: { readonly label: string; readonly read: () => string | undefined } | undefined
        readonly stdout: (text: string) => void
        readonly stderr: (text: string) => void
        /** Runs the plan of a verb that has children: steps that are commands of this CLI, and judges (shared/orchestrate). */
        readonly orchestrate?: Orchestrate | undefined
        /** The dev verbs of `starci app stack` (up, prepare): the governed runner of their heavy commands (`npm ci`, a compose build or up). */
        readonly stackIo?: { readonly heavy?: HeavyCommandRun | undefined } | undefined
    }

    /** Runs one `starci app` verb (`argv[0]`) with its arguments; resolves to its exit code. */
    export function main(argv: readonly string[], io: HfsIo): Promise<number>
}


declare module "@starci/hfs/form-bounds" {
    /** The GraphQL Code Generator plugin: the typed form limits of a schema's input-field directives, as module source. */
    export function inputBoundsPlugin(schema: unknown): string
    /** The module source of no GraphQL form limits, for an app whose last schema snapshot is gone. */
    export function emptyInputBoundsSource(): string
    /** Refuses differing bounds on one input name across several service schemas. */
    export function assertCompatibleInputBounds(schemas: Readonly<Record<string, unknown>>): void
    /** The module source of REST_INPUT_BOUNDS from emitted OpenAPI contracts, keyed by service. */
    export function openApiBoundsSource(contracts: Readonly<Record<string, unknown>>): string
}

// The custody readers `starci app secret materialize` uses, with which a live suite's verify reads its declared keys (command/test/custody.ts).
declare module "@starci/hfs/runtime/scripts/hfs/secret-store.mjs" {
    /** The sealed member files (`<slug>.enc.yaml`) of an environment's secrets folder, sorted; none when the folder is absent. */
    export function sealedFiles(directory: string): string[]
    /** The decrypted KEY map of one sealed member, through the sops seam. */
    export function readMap(file: string, sops: unknown): Readonly<Record<string, string>>
    /** Seals named values into one sealed member (merging what it holds), to the public age recipients given (starci vps seals to the owner key). */
    export function writeSecret(request: { readonly file: string; readonly values: Record<string, string>; readonly age: string[]; readonly sops: unknown }): void
}

declare module "@starci/hfs/runtime/scripts/hfs/secret-document.mjs" {
    /** The key names a sealed document holds, its format and recipients, read without decrypting anything. */
    export function envelopeOf(text: string): { readonly format: string; readonly keys: readonly string[]; readonly recipients: readonly string[] }
}

declare module "@starci/hfs/runtime/scripts/hfs/secret-sops.mjs" {
    /** The sops seam of the app at `repoRoot`, with its age identity resolved as `starci app secret` resolves it (`host` its last source). */
    export function defaultSops(env?: NodeJS.ProcessEnv, repoRoot?: string, platform?: NodeJS.Platform, tools?: undefined, host?: { readonly label: string; readonly read: () => string | undefined }): unknown
}

// The slot reader opt-in pattern ownership uses (harness/hfs-patterns.ts): the manifest, and the slot owning one app-relative path.
declare module "@starci/hfs/runtime/scripts/hfs/slots.mjs" {
    /** One slot of the manifest, as far as the CLI reads it. */
    interface ManifestSlot {
        readonly id: string
        readonly presence?: string
        readonly pattern?: string
        readonly profiles?: readonly string[]
    }
    /** The slot manifest @starci/hfs ships (knowledge/hfs/slots.yaml), validated. */
    export function loadSlotManifest(): { readonly slots: readonly ManifestSlot[] }
}

declare module "@starci/hfs/runtime/scripts/hfs/check.mjs" {
    /** Which slot owns one path relative to the app root at `repoRoot`, judged against that app's hfs.json. */
    export function explainPath(input: { readonly repoRoot: string; readonly input: string; readonly manifest?: unknown }): { readonly status: string; readonly slot?: string }
}
