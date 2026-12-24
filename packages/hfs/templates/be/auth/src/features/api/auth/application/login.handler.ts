// Managed by @starci/hfs (slot be.feature.auth): starci app check compares this file with its template.
import { CommandHandler } from "@nestjs/cqrs"
import { IdentitySignInService } from "@modules/domain/identity"
import type { AccessGrant } from "@modules/integrations/passport"
import { ICQRSHandler } from "@modules/platform/cqrs"
import { InjectLogger, type Logger } from "@modules/platform/logging"
import { LoginCommand } from "./login.command"

@CommandHandler(LoginCommand)
/** Signs in with email and password through the local strategy and opens a session. */
export class LoginHandler extends ICQRSHandler<LoginCommand, AccessGrant> {
    constructor(
        @InjectLogger() logger: Logger,
        private readonly signIn: IdentitySignInService,
    ) {
        super(logger)
    }

    protected override process(command: LoginCommand): Promise<AccessGrant> {
        return this.signIn.login(command.params.request.exchange)
    }
}
