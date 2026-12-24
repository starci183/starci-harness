// Managed by @starci/hfs (slot be.feature.auth): starci app check compares this file with its template.
import { Command } from "@nestjs/cqrs"
import type { GoogleRedirect } from "@modules/integrations/passport"
import type { PublicExecuteParams } from "@modules/platform/cqrs"
import type { ExchangeRequest } from "./auth.contracts"

/** Finishes the Google round trip. */
export class GoogleCompleteCommand extends Command<GoogleRedirect> {
    constructor(readonly params: PublicExecuteParams<ExchangeRequest>) {
        super()
    }
}
