// Managed by @starci/hfs (slot be.feature.auth): starci app check compares this file with its template.
import { IsOptional, IsString, MaxLength } from "class-validator"

/** The query that starts a sign-in with a provider other than Google (GitHub). */
export class ProviderStartRequest {
    /** An absolute address on the web origin, or a path, to land on afterwards. */
    @IsOptional()
    @IsString()
    @MaxLength(1024)
    returnTo?: string

    /** A path to land on afterwards (the older spelling of returnTo). */
    @IsOptional()
    @IsString()
    @MaxLength(512)
    next?: string
}
