import type { DynamicModule, FactoryProvider, ModuleMetadata, Provider } from "@nestjs/common"
import { Inject, Module } from "@nestjs/common"
import { createSteps } from "../create.ts"
import type { Steps, StepsParts, StepsSettings } from "../create.ts"

/** Token of `StepRuns`. */
export const STEP_RUNS: unique symbol = Symbol("starci.steps.runs")
/** Token of `RunReports`. */
export const RUN_REPORTS: unique symbol = Symbol("starci.steps.reports")
/** Token of `RunChildren`. */
export const RUN_CHILDREN: unique symbol = Symbol("starci.steps.children")
/** Token of `KnownSecrets`. */
export const KNOWN_SECRETS: unique symbol = Symbol("starci.steps.secrets")
/** Token of `SecretAsker`. */
export const SECRET_ASKER: unique symbol = Symbol("starci.steps.asker")

const STEPS: unique symbol = Symbol("starci.steps")

/** Injects the engine. Parameter type: StepRuns. */
export const InjectStepRuns = (): ParameterDecorator => Inject(STEP_RUNS)
/** Injects the reports. Parameter type: RunReports. */
export const InjectRunReports = (): ParameterDecorator => Inject(RUN_REPORTS)
/** Injects what takes the programs a step starts. Parameter type: RunChildren. */
export const InjectRunChildren = (): ParameterDecorator => Inject(RUN_CHILDREN)
/** Injects what takes the secrets a step reads. Parameter type: KnownSecrets. */
export const InjectKnownSecrets = (): ParameterDecorator => Inject(KNOWN_SECRETS)
/** Injects what asks for a secret or a typed word. Parameter type: SecretAsker. */
export const InjectSecretAsker = (): ParameterDecorator => Inject(SECRET_ASKER)

/** The settings, and the parts an app or a spec puts in place of those that ship. */
export interface StepsModuleSettings {
    readonly settings: StepsSettings
    readonly parts?: StepsParts
}

/** How the module gets its settings: from providers of the app, for the texts live in its message catalog. */
export interface StepsModuleOptions {
    /** True for one registration at the root of the app that every module sees. */
    readonly isGlobal?: boolean
    /** Modules that hold what `inject` names. */
    readonly imports?: ModuleMetadata["imports"]
    /** The tokens handed to `useFactory`, in order. */
    readonly inject?: FactoryProvider["inject"]
    /** Makes the settings. */
    readonly useFactory: (...injected: readonly never[]) => StepsModuleSettings | Promise<StepsModuleSettings>
}

const part = (provide: symbol, pick: (steps: Steps) => unknown): Provider => ({ provide, inject: [STEPS], useFactory: pick })

/** Gives a Nest program the engine, its reports and what its steps report to. */
export class StepsModule {
    readonly kind = "steps"

    /** Registers the engine once for the program. */
    static registerAsync({ isGlobal = false, imports = [], inject = [], useFactory }: StepsModuleOptions): DynamicModule {
        return {
            module: StepsModule,
            global: isGlobal,
            imports,
            providers: [
                {
                    provide: STEPS,
                    inject,
                    useFactory: async (...injected: readonly never[]): Promise<Steps> => {
                        const { settings, parts } = await useFactory(...injected)
                        return createSteps(settings, parts)
                    },
                },
                part(STEP_RUNS, (steps) => steps.runs),
                part(RUN_REPORTS, (steps) => steps.reports),
                part(RUN_CHILDREN, (steps) => steps.children),
                part(KNOWN_SECRETS, (steps) => steps.secrets),
                part(SECRET_ASKER, (steps) => steps.asker),
            ],
            exports: [STEP_RUNS, RUN_REPORTS, RUN_CHILDREN, KNOWN_SECRETS, SECRET_ASKER],
        }
    }
}

Module({})(StepsModule)
