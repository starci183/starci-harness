// Managed by @starci/hfs (slot be.feature.auth): starci app check compares this file with its template.
import { Command } from "@nestjs/cqrs"
import type { PublicExecuteParams } from "@modules/platform/cqrs"
import type { AddressData } from "./auth.contracts"

/** Mails a new confirmation link to an unconfirmed account; the answer never says whether the address has one. */
export class ResendCommand extends Command<void> {
    constructor(readonly params: PublicExecuteParams<AddressData>) {
        super()
    }
}
