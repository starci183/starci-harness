// Managed by @starci/hfs (slot be.feature.auth): starci app check compares this file with its template.
import { Command } from "@nestjs/cqrs"
import type { PublicExecuteParams } from "@modules/platform/cqrs"
import type { TokenData } from "./auth.contracts"

/** Spends a confirmation link and confirms the mailbox. */
export class ConfirmCommand extends Command<void> {
    constructor(readonly params: PublicExecuteParams<TokenData>) {
        super()
    }
}
