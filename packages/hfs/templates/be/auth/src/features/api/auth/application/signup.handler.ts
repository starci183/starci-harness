// Managed by @starci/hfs (slot be.feature.auth): starci app check compares this file with its template.
import { CommandHandler } from "@nestjs/cqrs"
// {{#signUpMail}}
import { IdentityEmailService } from "@modules/domain/identity"
// {{/signUpMail}}
// {{#signUpDirect}}
import { IdentitySignUpService } from "@modules/domain/identity"
import type { AccessGrant } from "@modules/integrations/passport"
// {{/signUpDirect}}
import { ICQRSHandler } from "@modules/platform/cqrs"
import { InjectLogger, type Logger } from "@modules/platform/logging"
import { SignupCommand } from "./signup.command"

@CommandHandler(SignupCommand)
// {{#signUpMail}}
/** Creates an unconfirmed password account and mails the confirmation link; the answer never says whether the address already had an account. */
export class SignupHandler extends ICQRSHandler<SignupCommand, void> {
// {{/signUpMail}}
// {{#signUpDirect}}
/** Creates a password account and signs the person in; an address that already has an account is refused. */
export class SignupHandler extends ICQRSHandler<SignupCommand, AccessGrant> {
// {{/signUpDirect}}
    constructor(
        @InjectLogger() logger: Logger,
        // {{#signUpMail}}
        private readonly email: IdentityEmailService,
        // {{/signUpMail}}
        // {{#signUpDirect}}
        private readonly signUp: IdentitySignUpService,
        // {{/signUpDirect}}
    ) {
        super(logger)
    }

    // {{#signUpMail}}
    protected override process(command: SignupCommand): Promise<void> {
        return this.email.signup(
            command.params.request.email,
            command.params.request.password,
            command.params.request.language,
            command.params.request.name,
        )
    }
    // {{/signUpMail}}
    // {{#signUpDirect}}
    protected override process(command: SignupCommand): Promise<AccessGrant> {
        return this.signUp.signup(command.params.request.exchange, command.params.request)
    }
    // {{/signUpDirect}}
}
