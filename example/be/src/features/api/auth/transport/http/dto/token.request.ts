// Managed by @starci/hfs (slot be.feature.auth): starci app check compares this file with its template.
import { IsString, MaxLength, MinLength } from "class-validator"

/** The posted link token. */
export class TokenRequest {
    /** The token the link carries. */
    @IsString()
    @MinLength(16)
    @MaxLength(256)
    token!: string
}
