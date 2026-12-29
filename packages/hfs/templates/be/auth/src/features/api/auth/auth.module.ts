// Managed by @starci/hfs (slot be.feature.auth): starci app check compares this file with its template.
import { Module } from "@nestjs/common"
import { LoginHandler } from "./application/login.handler"
import { RefreshHandler } from "./application/refresh.handler"
import { SessionHandler } from "./application/session.handler"
import { LogoutHandler } from "./application/logout.handler"
import { GoogleBeginHandler } from "./application/google-begin.handler"
import { GoogleCompleteHandler } from "./application/google-complete.handler"
import { ProviderBeginHandler } from "./application/provider-begin.handler"
import { ProviderCompleteHandler } from "./application/provider-complete.handler"
import { GetJwksHandler } from "./application/get-jwks.handler"
import { SignupHandler } from "./application/signup.handler"
// {{#signUpMail}}
import { ResendHandler } from "./application/resend.handler"
import { ConfirmHandler } from "./application/confirm.handler"
import { ForgotHandler } from "./application/forgot.handler"
import { ResetHandler } from "./application/reset.handler"
// {{/signUpMail}}
import { ConfigurableModuleClass } from "./auth.module-definition"

@Module({
    providers: [
        LoginHandler,
        RefreshHandler,
        SessionHandler,
        LogoutHandler,
        GoogleBeginHandler,
        GoogleCompleteHandler,
        ProviderBeginHandler,
        ProviderCompleteHandler,
        GetJwksHandler,
        SignupHandler,
        // {{#signUpMail}}
        ResendHandler,
        ConfirmHandler,
        ForgotHandler,
        ResetHandler,
        // {{/signUpMail}}
    ],
})
/** The auth feature: the handlers behind the sign-in doors. */
export class AuthApiModule extends ConfigurableModuleClass {}
