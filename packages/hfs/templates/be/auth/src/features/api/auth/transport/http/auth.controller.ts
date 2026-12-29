// Managed by @starci/hfs (slot be.feature.auth): starci app check compares this file with its template.
import { Body, Controller, Get, HttpCode, Post, Query, Redirect, Req, Res } from "@nestjs/common"
import type { CommandBus, QueryBus } from "@nestjs/cqrs"
import type { Request, Response } from "express"
import { Public, PublicReason } from "@modules/domain/identity"
import type { AccessGrant, GoogleRedirect, JwksDocument } from "@modules/integrations/passport"
import { InjectCommandBus, InjectQueryBus } from "@modules/platform/cqrs"
import { RateLimit, RateTier } from "@modules/platform/http-security"
import { SignupCommand } from "../../application/signup.command"
// {{#signUpMail}}
import { ResendCommand } from "../../application/resend.command"
import { ConfirmCommand } from "../../application/confirm.command"
import { ForgotCommand } from "../../application/forgot.command"
import { ResetCommand } from "../../application/reset.command"
// {{/signUpMail}}
import { GetJwksQuery } from "../../application/get-jwks.query"
import { GoogleBeginCommand } from "../../application/google-begin.command"
import { GoogleCompleteCommand } from "../../application/google-complete.command"
import { ProviderBeginCommand } from "../../application/provider-begin.command"
import { ProviderCompleteCommand } from "../../application/provider-complete.command"
import { LoginCommand } from "../../application/login.command"
import { LogoutCommand } from "../../application/logout.command"
import { RefreshCommand } from "../../application/refresh.command"
import { SessionCommand } from "../../application/session.command"
// {{#signUpMail}}
import { ForgotRequest } from "./dto/forgot.request"
// {{/signUpMail}}
import { GoogleStartRequest } from "./dto/google-start.request"
import { LoginRequest } from "./dto/login.request"
import { ProviderStartRequest } from "./dto/provider-start.request"
// {{#signUpMail}}
import { ResendRequest } from "./dto/resend.request"
import { ResetRequest } from "./dto/reset.request"
// {{/signUpMail}}
import { SignupRequest } from "./dto/signup.request"
// {{#signUpMail}}
import { TokenRequest } from "./dto/token.request"
// {{/signUpMail}}
// {{authRestImports}}

// {{authRestDtos}}
/** The id the GitHub provider of @starci/auth names itself with (GITHUB_PROVIDER_ID); its doors are /auth/github and /auth/github/callback. */
const GITHUB = "github"

@Controller("auth")
// {{authRestClass}}
// {{#signUpMail}}
/** The cookie doors of sign-in: email and password, the email doors (sign up, confirm, resend, forgot, reset), Google, GitHub, refresh, session, sign-out and the public keys. */
// {{/signUpMail}}
// {{#signUpDirect}}
/** The cookie doors of sign-in: email and password, sign-up, Google, GitHub, refresh, session, sign-out and the public keys. */
// {{/signUpDirect}}
export class AuthController {
    constructor(
        @InjectCommandBus() private readonly commandBus: CommandBus,
        @InjectQueryBus() private readonly queryBus: QueryBus,
    ) {}

    /** Signs in with email and password; the refresh token is set as an httpOnly cookie. */
    @Post("login")
    // {{authRestLogin}}
    @HttpCode(200)
    @Public({ reason: PublicReason.AuthHandshake })
    @RateLimit(RateTier.Strict)
    login(
        @Body() _body: LoginRequest,
        @Req() req: Request,
        @Res({ passthrough: true }) res: Response,
    ): Promise<AccessGrant> {
        return this.commandBus.execute(new LoginCommand({ request: { exchange: { req, res } } }))
    }

    /** Rotates the refresh cookie and answers a new access token; a bad cookie is cleared. */
    @Post("refresh")
    // {{authRestRefresh}}
    @HttpCode(200)
    @Public({ reason: PublicReason.AuthHandshake })
    @RateLimit(RateTier.Strict)
    refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<AccessGrant> {
        return this.commandBus.execute(new RefreshCommand({ request: { exchange: { req, res } } }))
    }

    /** Answers a fresh access token for the cookie session WITHOUT rotating the cookie, so parallel requests of one browser never race. */
    @Get("session")
    // {{authRestSession}}
    @Public({ reason: PublicReason.AuthHandshake })
    @RateLimit(RateTier.Strict)
    session(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<AccessGrant> {
        return this.commandBus.execute(new SessionCommand({ request: { exchange: { req, res } } }))
    }

    /** Ends the session of the refresh cookie and clears it. */
    @Post("logout")
    // {{authRestLogout}}
    @HttpCode(204)
    @Public({ reason: PublicReason.AuthHandshake })
    @RateLimit(RateTier.Strict)
    logout(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<void> {
        return this.commandBus.execute(new LogoutCommand({ request: { exchange: { req, res } } }))
    }

    /** Sends the browser to Google (authorization code with state and PKCE); `returnTo` is an absolute address on the web origin or a path. */
    @Get("google")
    // {{authRestGoogle}}
    @Public({ reason: PublicReason.AuthHandshake })
    @RateLimit(RateTier.Strict)
    google(@Query() _query: GoogleStartRequest, @Req() req: Request, @Res() res: Response): Promise<void> {
        return this.commandBus.execute(new GoogleBeginCommand({ request: { exchange: { req, res } } }))
    }

    /** Google sends the browser back here; the session cookie is set and the browser lands on the web app (or its sign-in page on failure). */
    @Get("google/callback")
    // {{authRestGoogleCallback}}
    @Redirect()
    @Public({ reason: PublicReason.AuthHandshake })
    @RateLimit(RateTier.Strict)
    googleCallback(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<GoogleRedirect> {
        return this.commandBus.execute(new GoogleCompleteCommand({ request: { exchange: { req, res } } }))
    }

    /**
     * Sends the browser to GitHub (authorization code with state and PKCE); `returnTo` is an absolute address on the web origin or a path.
     * A deployment whose passport configuration registers no GitHub provider answers PASSPORT_PROVIDER_UNAVAILABLE.
     */
    @Get("github")
    // {{authRestGithub}}
    @Public({ reason: PublicReason.AuthHandshake })
    @RateLimit(RateTier.Strict)
    github(@Query() _query: ProviderStartRequest, @Req() req: Request, @Res() res: Response): Promise<void> {
        return this.commandBus.execute(
            new ProviderBeginCommand({ request: { provider: GITHUB, exchange: { req, res } } }),
        )
    }

    /** GitHub sends the browser back here; the session cookie is set and the browser lands on the web app (or its sign-in page on failure). */
    @Get("github/callback")
    // {{authRestGithubCallback}}
    @Redirect()
    @Public({ reason: PublicReason.AuthHandshake })
    @RateLimit(RateTier.Strict)
    githubCallback(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<GoogleRedirect> {
        return this.commandBus.execute(
            new ProviderCompleteCommand({ request: { provider: GITHUB, exchange: { req, res } } }),
        )
    }

    // {{#signUpMail}}
    /** Creates an unconfirmed account and mails the confirmation link; always answers 204. */
    // {{/signUpMail}}
    // {{#signUpDirect}}
    /** Creates an account and signs the person in, as the login door does; an address that already has one is refused with IDENTITY_EMAIL_TAKEN. */
    // {{/signUpDirect}}
    @Post("signup")
    // {{authRestSignup}}
    // {{#signUpMail}}
    @HttpCode(204)
    @Public({ reason: PublicReason.AuthHandshake })
    @RateLimit(RateTier.Strict)
    signup(@Body() body: SignupRequest): Promise<void> {
        return this.commandBus.execute(
            new SignupCommand({
                request: { email: body.email, password: body.password, name: body.name, language: body.language },
            }),
        )
    }
    // {{/signUpMail}}
    // {{#signUpDirect}}
    @HttpCode(200)
    @Public({ reason: PublicReason.AuthHandshake })
    @RateLimit(RateTier.Strict)
    signup(
        @Body() body: SignupRequest,
        @Req() req: Request,
        @Res({ passthrough: true }) res: Response,
    ): Promise<AccessGrant> {
        return this.commandBus.execute(
            new SignupCommand({
                request: { exchange: { req, res }, email: body.email, password: body.password, name: body.name },
            }),
        )
    }
    // {{/signUpDirect}}

    // {{#signUpMail}}
    /** Mails a new confirmation link; always answers 204. */
    @Post("resend")
    // {{authRestResend}}
    @HttpCode(204)
    @Public({ reason: PublicReason.AuthHandshake })
    @RateLimit(RateTier.Strict)
    resend(@Body() body: ResendRequest): Promise<void> {
        return this.commandBus.execute(new ResendCommand({ request: { email: body.email, language: body.language } }))
    }

    /** Spends a confirmation link; a spent, expired or unknown link is refused with IDENTITY_RESET_TOKEN_INVALID. */
    @Post("confirm")
    // {{authRestConfirm}}
    @HttpCode(204)
    @Public({ reason: PublicReason.AuthHandshake })
    @RateLimit(RateTier.Strict)
    confirm(@Body() body: TokenRequest): Promise<void> {
        return this.commandBus.execute(new ConfirmCommand({ request: { token: body.token } }))
    }

    /** Mails a password reset link when the address has an account; always answers 204. */
    @Post("forgot")
    // {{authRestForgot}}
    @HttpCode(204)
    @Public({ reason: PublicReason.AuthHandshake })
    @RateLimit(RateTier.Strict)
    forgot(@Body() body: ForgotRequest): Promise<void> {
        return this.commandBus.execute(new ForgotCommand({ request: { email: body.email, language: body.language } }))
    }

    /** Spends a reset link and sets the new password; every session of the person ends. */
    @Post("reset")
    // {{authRestReset}}
    @HttpCode(204)
    @Public({ reason: PublicReason.AuthHandshake })
    @RateLimit(RateTier.Strict)
    reset(@Body() body: ResetRequest): Promise<void> {
        return this.commandBus.execute(new ResetCommand({ request: { token: body.token, password: body.password } }))
    }

    // {{/signUpMail}}
    /** The public keys access tokens verify against. */
    @Get("jwks")
    // {{authRestJwks}}
    @Public({ reason: PublicReason.AuthHandshake })
    @RateLimit(RateTier.Strict)
    jwks(): Promise<JwksDocument> {
        return this.queryBus.execute(new GetJwksQuery({ request: {} }))
    }
}
