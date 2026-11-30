// Managed by starci app sync (slot be.feature.auth); do not edit: run "npx starci app sync --execute".
import { Command } from "@nestjs/cqrs"
import type { GoogleRedirect } from "@modules/integrations/passport"
import type { PublicExecuteParams } from "@modules/platform/cqrs"
import type { ProviderExchangeRequest } from "./auth.contracts"

/** Finishes a sign-in provider's round trip (GitHub). */
export class ProviderCompleteCommand extends Command<GoogleRedirect> {
    constructor(readonly params: PublicExecuteParams<ProviderExchangeRequest>) {
        super()
    }
}
