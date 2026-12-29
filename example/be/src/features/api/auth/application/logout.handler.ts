// Managed by @starci/hfs (slot be.feature.auth): starci app check compares this file with its template.
import { CommandHandler } from "@nestjs/cqrs"
import { IdentitySignInService } from "@modules/domain/identity"
import { ICQRSHandler } from "@modules/platform/cqrs"
import { InjectLogger, type Logger } from "@modules/platform/logging"
import { LogoutCommand } from "./logout.command"

@CommandHandler(LogoutCommand)
/** Ends the session of the refresh cookie and clears it. */
export class LogoutHandler extends ICQRSHandler<LogoutCommand, void> {
    constructor(
        @InjectLogger() logger: Logger,
        private readonly signIn: IdentitySignInService,
    ) {
        super(logger)
    }

    protected override process(command: LogoutCommand): Promise<void> {
        return this.signIn.logout(command.params.request.exchange)
    }
}
