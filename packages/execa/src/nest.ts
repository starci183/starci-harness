import { Inject, Module } from "@nestjs/common"
import { resolveExecutable, run, runSync, startProcess } from "./index.ts"

/** Command launchers available to a Nest process adapter. */
export interface Execa {
    readonly resolveExecutable: typeof resolveExecutable
    readonly run: typeof run
    readonly startProcess: typeof startProcess
    readonly runSync: typeof runSync
}

/** Override this token in a Nest testing module to avoid starting processes. */
export const EXECA: unique symbol = Symbol.for("@starci/execa/client")

/** Inject the client provided by ExecaModule into a constructor parameter. */
export const InjectExeca = (): ParameterDecorator & { readonly __injects?: Execa } => Inject(EXECA)

const client: Execa = Object.freeze({ resolveExecutable, run, runSync, startProcess })

/** Import in the module that owns the process adapter. */
export class ExecaModule {
    readonly kind = "execa"
}

Module({ providers: [{ provide: EXECA, useValue: client }], exports: [EXECA] })(ExecaModule)
