// Managed by @starci/hfs (slot be.feature.auth): starci app check compares this file with its template.
import { IsString, MaxLength, MinLength } from "class-validator"

/** The posted link token and new password. */
export class ResetRequest {
    /** The token the link carries. A link cut short in the mail is looked up as any other and told the same way, so no least length is asked. */
    @IsString()
    @MaxLength(2048)
    token!: string

    /** The new password. */
    @IsString()
    @MinLength(1)
    @MaxLength(128)
    password!: string
}
