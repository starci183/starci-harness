// Managed by @starci/hfs (slot be.identity.sign-in): starci app check compares this file with its template.
import { Injectable } from "@nestjs/common"
import type { EntityManager } from "typeorm"
import {
    AuthError,
    isAcceptablePassword,
    normalizeEmail,
    type AccessGrant,
    type AuthPasswords,
    type HttpExchange,
    type SignInBudget,
} from "@modules/integrations/passport"
import { InjectClock, type Clock } from "@modules/platform/clock"
import { InjectEntityManagerOf } from "@modules/platform/database"
import { InjectIds, type Ids } from "@modules/platform/ids"
import { IdentityError, IdentityErrorCode } from "./errors/identity.error"
import { InjectAuthPasswords, InjectSignInBudget } from "./identity.decorators"
import { accountDoors, type NewAccount } from "./persistence/account-doors.port"
import { IdentitySignInService } from "./sign-in.service"

/** What a person signs up with. */
export interface SignUpDetails {
    /** The sign-in address, as typed. */
    readonly email: string
    /** The chosen password. */
    readonly password: string
    /** The person's full name, when the request names one. */
    readonly name: string | undefined
}

@Injectable()
/** Sign-up without a mail: it creates the account and opens the session the login door opens. Nobody proved the address, and the account says so. */
export class IdentitySignUpService {
    constructor(
        @InjectEntityManagerOf("{{identityConnection}}") private readonly entityManager: EntityManager,
        @InjectAuthPasswords() private readonly passwords: AuthPasswords,
        @InjectSignInBudget() private readonly budget: SignInBudget,
        @InjectClock() private readonly clock: Clock,
        @InjectIds() private readonly ids: Ids,
        private readonly signIn: IdentitySignInService,
    ) {}

    /**
     * Creates a password account with an unproven address and signs the person in. An address that already has an account is refused with
     * EmailTaken; every attempt, a refused one too, counts against the sign-up budget of the address.
     */
    async signup(exchange: HttpExchange, details: SignUpDetails): Promise<AccessGrant> {
        const address = normalizeEmail(details.email)
        await this.admit(address)
        if (!isAcceptablePassword(details.password))
            throw new IdentityError({ code: IdentityErrorCode.PasswordInvalid })
        if (await this.isTaken(address)) throw new IdentityError({ code: IdentityErrorCode.EmailTaken })
        await this.create({
            id: this.ids.next(),
            email: address,
            hash: await this.passwords.hash(details.password),
            confirmed: false,
            meta: JSON.stringify(details.name === undefined ? {} : { full_name: details.name, name: details.name }),
            now: this.clock.now(),
        })
        // Failed sign-ins of an address that had no account guessed no password of this one.
        await this.budget.clear("login", address)
        return this.signIn.login(exchange)
    }

    private async isTaken(address: string): Promise<boolean> {
        return (await accountDoors.userByEmail(this.entityManager, address)) !== undefined
    }

    /** Creates the account; of two sign-ups of one address at once the unique index admits one, and the other is refused like any taken address. */
    private async create(account: NewAccount): Promise<void> {
        try {
            await accountDoors.createUser(this.entityManager, account)
        } catch (cause) {
            if (await this.isTaken(account.email))
                throw new IdentityError({ code: IdentityErrorCode.EmailTaken, cause })
            throw cause
        }
    }

    private async admit(address: string): Promise<void> {
        try {
            await this.budget.admit("signup", address)
        } catch (cause) {
            if (cause instanceof AuthError) throw new IdentityError({ code: IdentityErrorCode.TooManyAttempts, cause })
            throw cause
        }
    }
}
