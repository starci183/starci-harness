// Managed by @starci/hfs (slot be.feature.auth): starci app check compares this file with its template.
// {{#signUpMail}}
import { IsEmail, IsIn, IsOptional, IsString, MaxLength, MinLength } from "class-validator"
import type { MailLanguage } from "@modules/integrations/mail"
// {{/signUpMail}}
// {{#signUpDirect}}
// {{authRestBodyImport}}
import { IsEmail, IsOptional, IsString, MaxLength, MinLength } from "class-validator"
// {{/signUpDirect}}

/** The posted sign-up data. */
export class SignupRequest {
    /** The sign-in address. */
    // {{#signUpDirect}}
    // {{authRestBodyEmail}}
    // {{/signUpDirect}}
    @IsEmail()
    @MaxLength(254)
    email!: string

    /** The password. */
    // {{#signUpDirect}}
    // {{authRestBodyPassword}}
    // {{/signUpDirect}}
    @IsString()
    @MinLength(1)
    @MaxLength(128)
    password!: string

    /** The person's full name, kept on the account's profile keys; left out, the account has none. */
    // {{#signUpDirect}}
    // {{authRestBodyName}}
    // {{/signUpDirect}}
    @IsOptional()
    @IsString()
    @MinLength(1)
    @MaxLength(200)
    name?: string
    // {{#signUpMail}}

    /** The language of the mail; the app's default when left out. */
    @IsOptional()
    @IsIn(["vi", "en"])
    language?: MailLanguage
    // {{/signUpMail}}
}
