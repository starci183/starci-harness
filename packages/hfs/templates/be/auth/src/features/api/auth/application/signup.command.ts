// Managed by @starci/hfs (slot be.feature.auth): starci app check compares this file with its template.
import { Command } from "@nestjs/cqrs"
// {{#signUpDirect}}
import type { AccessGrant } from "@modules/integrations/passport"
// {{/signUpDirect}}
import type { PublicExecuteParams } from "@modules/platform/cqrs"
import type { SignupData } from "./auth.contracts"

// {{#signUpMail}}
/** Creates an unconfirmed password account and mails the confirmation link; the answer never says whether the address already had an account. */
export class SignupCommand extends Command<void> {
// {{/signUpMail}}
// {{#signUpDirect}}
/** Creates a password account and signs the person in; an address that already has an account is refused. */
export class SignupCommand extends Command<AccessGrant> {
// {{/signUpDirect}}
    constructor(readonly params: PublicExecuteParams<SignupData>) {
        super()
    }
}
