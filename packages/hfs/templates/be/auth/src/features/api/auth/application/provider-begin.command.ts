// Managed by starci app sync (slot be.feature.auth); do not edit: run "npx starci app sync --execute".
import { Command } from "@nestjs/cqrs"
import type { PublicExecuteParams } from "@modules/platform/cqrs"
import type { ProviderExchangeRequest } from "./auth.contracts"

/** Starts a sign-in provider's round trip (GitHub): the strategy writes the redirect and the signed state cookie. */
export class ProviderBeginCommand extends Command<void> {
    constructor(readonly params: PublicExecuteParams<ProviderExchangeRequest>) {
        super()
    }
}
