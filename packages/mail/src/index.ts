import { resolveMailOptions } from "./options.ts"
import type { MailOptions } from "./options.ts"
import type { Mailer } from "./port.ts"
import { MailService } from "./service.ts"
import { SmtpTransport } from "./smtp.ts"

/** The port over SMTP for plain Node (a script, a worker); a Nest app registers `MailModule` instead. */
export const createMailer = (options: MailOptions): Mailer & { onModuleDestroy(): void } => {
    const resolved = resolveMailOptions(options)
    return new MailService(new SmtpTransport(resolved), resolved)
}

export { MailModule } from "./mail.module.ts"
export type { MailModuleExtras, MailRegisterAsyncOptions, MailRegisterOptions } from "./mail.module.ts"
export { MAILER } from "./tokens.ts"
export { MAIL_ERROR_CODES, MAIL_ERROR_KINDS, MailError } from "./errors.ts"
export type { MailErrorCode, MailErrorKind } from "./errors.ts"
export type { MailAuth, MailOptions, MailSecurity, MailSender, SecretInput } from "./options.ts"
export type { MailAttachment, MailMessage, Mailer, RenderedMail, SendMailRequest, SentMail } from "./port.ts"
export { PUBLIC_MAIL_PORTS, assertSmtpTarget, isPrivateAddress, isWellFormedHost } from "./target.ts"
export type { ResolveAddresses, SmtpTargetPolicy } from "./target.ts"
export { DEFAULT_ACCENT, SafeHtml, escapeHtml, html, oneLine, raw, renderTransactional, safeUrl } from "./render.ts"
export type { HtmlValue, MailAction, MailBrand, TransactionalMail } from "./render.ts"
export type { MailEnvelope, MailTransport } from "./transport.ts"
export { isValidMailbox, isValidMessageId } from "./policy.ts"
export { MailService } from "./service.ts"
export { classifySmtpFailure } from "./smtp.ts"
