// Managed by @starci/hfs (slot be.feature.auth): starci app check compares this file with its template.
import { IsEmail, IsIn, IsOptional, MaxLength } from "class-validator"
import type { MailLanguage } from "@modules/integrations/mail"

/** The posted address of a password reset request. */
export class ForgotRequest {
    /** The sign-in address. */
    @IsEmail()
    @MaxLength(254)
    email!: string

    /** The language of the mail; the app's default when left out. */
    @IsOptional()
    @IsIn(["vi", "en"])
    language?: MailLanguage
}
