/** What an outside request answered. Only `outsideCall` and `outsideWork` make one, so an act that must answer it cannot leave both out: it does not compile. */
export class OutsideAnswer<T> {
    readonly #value: T

    constructor(value: T) {
        this.#value = value
    }

    /** The answer itself, for what the act still does with it. */
    get value(): T {
        return this.#value
    }
}
