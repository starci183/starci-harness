// Managed by @starci/hfs (slot be.feature.auth): starci app check compares this file with its template.
// {{#signUpMail}}
import type { MailLanguage } from "@modules/integrations/mail"
// {{/signUpMail}}
import type { HttpExchange } from "@modules/integrations/passport"

/** One cookie door of sign-in: the request and response the strategy or the refresh cookie work on. */
export interface ExchangeRequest {
    /** The request and response. */
    readonly exchange: HttpExchange
}

/** One cookie door of a sign-in provider other than Google: the provider id (`github`) and the request and response. */
export interface ProviderExchangeRequest extends ExchangeRequest {
    /** The provider id, as the sign-in provider names itself. */
    readonly provider: string
}

/** A request with nothing in it. */
export type EmptyRequest = Record<string, never>

// {{#signUpMail}}
/** The posted data of the signup door. */
export interface SignupData {
// {{/signUpMail}}
// {{#signUpDirect}}
/** The posted data of the signup door, with the request and response its session cookie works on. */
export interface SignupData extends ExchangeRequest {
// {{/signUpDirect}}
    /** The sign-in address. */
    readonly email: string
    /** The chosen password. */
    readonly password: string
    /** The person's full name, when the request names one. */
    readonly name: string | undefined
    // {{#signUpMail}}
    /** The language of the confirmation mail, when the request names one. */
    readonly language: MailLanguage | undefined
    // {{/signUpMail}}
}
// {{#signUpMail}}

/** The posted data of the resend and forgot doors. */
export interface AddressData {
    /** The address the mail goes to. */
    readonly email: string
    /** The language of the mail, when the request names one. */
    readonly language: MailLanguage | undefined
}

/** The link token of the confirm door. */
export interface TokenData {
    /** The token the link carries. */
    readonly token: string
}

/** The posted data of the reset door. */
export interface ResetData {
    /** The token the link carries. */
    readonly token: string
    /** The new password. */
    readonly password: string
}
// {{/signUpMail}}
