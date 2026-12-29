// Managed by @starci/hfs (slot be.feature.auth): starci app check compares this file with its template.
import { CommandHandler } from "@nestjs/cqrs"
import { IdentitySignInService } from "@modules/domain/identity"
import { ICQRSHandler } from "@modules/platform/cqrs"
import { InjectLogger, type Logger } from "@modules/platform/logging"
import { ProviderBeginCommand } from "./provider-begin.command"

@CommandHandler(ProviderBeginCommand)
/** Starts a sign-in provider's round trip; a provider the deployment has no client for is refused with ProviderUnavailable. */
export class ProviderBeginHandler extends ICQRSHandler<ProviderBeginCommand, void> {
    constructor(
        @InjectLogger() logger: Logger,
        private readonly signIn: IdentitySignInService,
    ) {
        super(logger)
    }

    protected override process(command: ProviderBeginCommand): Promise<void> {
        return this.signIn.beginProvider(command.params.request.provider, command.params.request.exchange)
    }
}
