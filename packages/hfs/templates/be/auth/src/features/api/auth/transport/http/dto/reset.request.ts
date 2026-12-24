// Managed by @starci/hfs (slot be.feature.auth): starci app check compares this file with its template.
import { IsString, MaxLength, MinLength } from "class-validator"

/** The posted link token and new password. */
export class ResetRequest {
    /** The token the link carries. */
    @IsString()
    @MinLength(16)
    @MaxLength(256)
    token!: string

    /** The new password. */
    @IsString()
    @MinLength(1)
    @MaxLength(128)
    password!: string
}
