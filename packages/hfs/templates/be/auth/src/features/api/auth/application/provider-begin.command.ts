// Managed by @starci/hfs (slot be.feature.auth): starci app check compares this file with its template.
import { Command } from "@nestjs/cqrs"
import type { PublicExecuteParams } from "@modules/platform/cqrs"
import type { ProviderExchangeRequest } from "./auth.contracts"

/** Starts a sign-in provider's round trip (GitHub): the strategy writes the redirect and the signed state cookie. */
export class ProviderBeginCommand extends Command<void> {
    constructor(readonly params: PublicExecuteParams<ProviderExchangeRequest>) {
        super()
    }
}
