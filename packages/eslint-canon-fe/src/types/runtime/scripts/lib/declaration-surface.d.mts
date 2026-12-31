// The types of runtime/scripts/lib/declaration-surface.mjs.

/** One export (or part of one) the declaration emit cannot write without inference. */
export interface SurfaceProblem {
  readonly code: number
  readonly start: number
  readonly length: number
  readonly name: string
  readonly annotate: string
  readonly reason: string
}

/** A script file: it has no declaration emit. */
export declare const SCRIPT: RegExp
/** A declaration file: it is its own surface. */
export declare const DECLARATION: RegExp
/** A TypeScript source file. */
export declare const TYPESCRIPT: RegExp
/** Whether `file` is a TypeScript source (not a declaration file) the declaration emit reads. */
export declare const isEmittableSource: (file: string) => boolean
/** The exports the declaration emit of a TypeScript source cannot write explicitly, or null when the compiler has no `transpileDeclaration`. */
export declare const declarationSurface: (ts: typeof import("typescript"), file: string, text: string, module?: number) => SurfaceProblem[] | null
