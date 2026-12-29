// Managed by @starci/hfs (slot be.feature.auth): starci app check compares this file with its template.
import { Command } from "@nestjs/cqrs"
import type { PublicExecuteParams } from "@modules/platform/cqrs"
import type { ResetData } from "./auth.contracts"

/** Spends a reset link: sets the new password and ends every session of the person. */
export class ResetCommand extends Command<void> {
    constructor(readonly params: PublicExecuteParams<ResetData>) {
        super()
    }
}
