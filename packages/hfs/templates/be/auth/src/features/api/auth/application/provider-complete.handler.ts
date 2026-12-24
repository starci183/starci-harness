// Managed by @starci/hfs (slot be.feature.auth): starci app check compares this file with its template.
import { CommandHandler } from "@nestjs/cqrs"
import { IdentitySignInService } from "@modules/domain/identity"
import type { GoogleRedirect } from "@modules/integrations/passport"
import { ICQRSHandler } from "@modules/platform/cqrs"
import { InjectLogger, type Logger } from "@modules/platform/logging"
import { ProviderCompleteCommand } from "./provider-complete.command"

@CommandHandler(ProviderCompleteCommand)
/** Finishes a sign-in provider's round trip; a failure lands on the sign-in page of the web app. */
export class ProviderCompleteHandler extends ICQRSHandler<ProviderCompleteCommand, GoogleRedirect> {
    constructor(
        @InjectLogger() logger: Logger,
        private readonly signIn: IdentitySignInService,
    ) {
        super(logger)
    }

    protected override process(command: ProviderCompleteCommand): Promise<GoogleRedirect> {
        return this.signIn.completeProvider(command.params.request.provider, command.params.request.exchange)
    }
}
