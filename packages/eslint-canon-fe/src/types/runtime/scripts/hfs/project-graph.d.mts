// The types of runtime/scripts/hfs/project-graph.mjs.
import type { GraphViolation } from "./architecture/surface.mjs"

/** The app workspace prefix (`apps/<name>`) for a side-relative path, or `undefined` outside apps. */
export declare const appScopeOf: (rel: string) => string | undefined

/** The lint-surface findings of the repository at `repoRoot`, by repository-relative path (built once per process and cached). */
export declare const projectGraph: (input: { readonly repoRoot: string; readonly runtimeRoot: string; readonly injectedTypeScript?: object; readonly scope?: string }) => { readonly byFile: Map<string, GraphViolation[]>; readonly files: number }

/** Forget every cached project graph, so the next run reads the disk again. */
export declare const resetProjectGraphs: () => void
