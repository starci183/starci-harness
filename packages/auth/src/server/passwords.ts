import bcrypt from "bcryptjs"

/** A valid bcrypt hash of this cost that nobody can match, compared when no account exists so a missing account costs the same time as a wrong password. */
const decoyHash = (cost: number): string => `$2b$${String(cost).padStart(2, "0")}$6RdlN0g82RrrsKDj5Hb7pu4B48ZqLbJd7F245q9CktC/LrHJyag9.`

/** The one owner of bcrypt: hashes new passwords and verifies hashes, including any written by another bcrypt implementation. */
export class AuthPasswords {
    readonly #cost: number

    constructor(options: { readonly bcryptCost: number }) {
        this.#cost = options.bcryptCost
    }

    /** A bcrypt hash of a new password. */
    hash(plain: string): Promise<string> {
        return bcrypt.hash(plain, this.#cost)
    }

    /** True when the password matches the stored hash (constant time); an empty stored hash is compared against a decoy and never matches. */
    async verify(plain: string, stored: string): Promise<boolean> {
        if (stored === "") {
            await bcrypt.compare(plain, decoyHash(this.#cost))
            return false
        }
        return bcrypt.compare(plain, stored)
    }
}
