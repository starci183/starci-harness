// Managed by @starci/hfs (slot be.feature.auth): starci app check compares this file with its template.
import { Command } from "@nestjs/cqrs"
import type { PublicExecuteParams } from "@modules/platform/cqrs"
import type { SignupData } from "./auth.contracts"

/** Creates an unconfirmed password account and mails the confirmation link; the answer never says whether the address already had an account. */
export class SignupCommand extends Command<void> {
    constructor(readonly params: PublicExecuteParams<SignupData>) {
        super()
    }
}
