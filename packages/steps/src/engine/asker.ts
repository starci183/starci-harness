import { STEPS_ERROR_CODES, StepsError } from "../errors.ts"
import type { Locale, RunScreen, StepWords } from "../ports.ts"
import type { KnownSecrets } from "./secrets.ts"

/** Where a secret comes from and what it must be. */
export interface AskSecretParams {
    /** The environment variable that is read first. */
    readonly env: string
    /** Asks a person twice and compares, for a secret that is made here. */
    readonly confirm: boolean
    /** The fewest characters it may have. */
    readonly least: number
}

/** Gets what must not stand in the input of a run, each time it is needed: a run that goes on asks again. */
export interface SecretAsker {
    /**
     * The secret under this key: the environment variable, else what a person types without showing it, else a refusal that names the variable. The question is the
     * text `ask.<key>`. What it answers is masked and refused in the journal from then on.
     */
    ask(key: string, params: AskSecretParams): Promise<string>
    /** Ends when a person has typed exactly this word at the question `ask.<key>`, and refuses otherwise. A flag such as `--yes` is the caller's to look at first. */
    confirmWord(key: string, word: string): Promise<void>
}

/** What an asker works with. */
export interface AskerParts {
    readonly screen: RunScreen
    readonly secrets: KnownSecrets
    readonly words: StepWords
    readonly locale: Locale
    /** Reads one variable of the environment. */
    readonly environment: (name: string) => string | undefined
}

/** The asker over its parts. */
export const secretAsker = ({ screen, secrets, words, locale, environment }: AskerParts): SecretAsker => {
    const question = (key: string, params = {}): string => words.get(key, params, locale)
    const typed = async (key: string, params: AskSecretParams): Promise<string | null> => {
        const first = await screen.ask(question(`ask.${key}`), true)
        if (first === null || !params.confirm) return first
        const second = await screen.ask(question("steps.askAgain"), true)
        if (second !== first) throw new StepsError({ code: STEPS_ERROR_CODES.SecretDiffers })
        return first
    }
    return {
        ask: async (key, params) => {
            const given = environment(params.env)
            const secret = given === undefined || given === "" ? await typed(key, params) : given
            if (secret === null || secret === "") throw new StepsError({ code: STEPS_ERROR_CODES.SecretMissing, params: { name: question(`ask.${key}.name`), variable: params.env } })
            secrets.learn(secret)
            if (secret.length < params.least) throw new StepsError({ code: STEPS_ERROR_CODES.SecretShort, params: { least: params.least } })
            return secret
        },
        confirmWord: async (key, word) => {
            const answer = await screen.ask(question(`ask.${key}`, { word }), false)
            if (answer?.trim() !== word) throw new StepsError({ code: STEPS_ERROR_CODES.WordMissing })
        },
    }
}
