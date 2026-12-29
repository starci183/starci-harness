// Managed by @starci/hfs (slot be.feature.auth): starci app check compares this file with its template.
import { Module } from "@nestjs/common"
import { AuthApiModule } from "../../auth.module"
import { AuthController } from "./auth.controller"
import { ConfigurableModuleClass } from "./auth-http.module-definition"

@Module({ imports: [AuthApiModule.register({})], controllers: [AuthController] })
/** The HTTP transport of the auth feature: the REST doors under /auth. */
export class AuthHttpModule extends ConfigurableModuleClass {}
