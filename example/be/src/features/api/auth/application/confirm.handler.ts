// Managed by @starci/hfs (slot be.feature.auth): starci app check compares this file with its template.
import { CommandHandler } from "@nestjs/cqrs"
import { IdentityEmailService } from "@modules/domain/identity"
import { ICQRSHandler } from "@modules/platform/cqrs"
import { InjectLogger, type Logger } from "@modules/platform/logging"
import { ConfirmCommand } from "./confirm.command"

@CommandHandler(ConfirmCommand)
/** Spends a confirmation link and confirms the mailbox. */
export class ConfirmHandler extends ICQRSHandler<ConfirmCommand, void> {
    constructor(
        @InjectLogger() logger: Logger,
        private readonly email: IdentityEmailService,
    ) {
        super(logger)
    }

    protected override process(command: ConfirmCommand): Promise<void> {
        return this.email.confirm(command.params.request.token)
    }
}
