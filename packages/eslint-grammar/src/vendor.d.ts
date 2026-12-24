/**
 * Types for the untyped JavaScript this package imports: this package's bundled `runtime/` scripts, and the sibling canon fixtures its specs read.
 * Each block declares exactly what is imported, read from the JavaScript implementation.
 */

declare module "*/runtime/scripts/lib/source-phrases.mjs" {
  /** The phrase list `dotKey` (`<group>.<list>`) of `root`, [] when absent. */
  export function phrasesOf(dotKey: string, root?: string): string[]
}

declare module "*/runtime/scripts/lib/regex.mjs" {
  /** `text` with every regular-expression metacharacter escaped, so it matches itself literally. */
  export function escapeRegExp(text: string): string
}

declare module "*/runtime/scripts/hfs/slots.mjs" {
  /** The opened manifest and resolver for the app or side folder at `repoRoot`. */
  export function openHfs(input?: { readonly root?: string; readonly repoRoot?: string }): import("./lib/types.ts").OpenedHfs
}

declare module "*/runtime/scripts/hfs/architecture/config.mjs" {
  type OpenedHfs = import("./lib/types.ts").OpenedHfs
  /** The layout contract of the repository at `repositoryRoot`: its workspace directories are relative to it. */
  export function loadArchitectureConfig(repositoryRoot: string, options?: { readonly hfs?: OpenedHfs }): { readonly workspaces: readonly string[] }
}

declare module "*/runtime/scripts/hfs/architecture/typescript.mjs" {
  /** A workspace package: its root folder, name, parsed manifest and `exports` map. */
  export interface Workspace {
    readonly root: string
    readonly workspace: boolean
    readonly name: string | null
    readonly manifest: unknown
    readonly exports: unknown
  }
  /** The source entry a workspace import resolves to without a build; null when none exists. */
  export function workspaceSourceEntry(ts: typeof import("typescript"), workspace: Workspace, specifier: string): string | null
}

declare module "*/runtime/engine/yaml.mjs" {
  /** Parse one YAML document (core schema, strict). */
  export function parseYaml(source: string): unknown
}

declare module "*/runtime/scripts/hfs/project-graph.mjs" {
  /** Forget every cached project graph, so the next rule run reads the disk again. */
  export function resetProjectGraphs(): void
}

/** The selected-export source graph shared with the universal boundary proof. */
