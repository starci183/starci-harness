import { SetMetadata } from "@nestjs/common"
import { injector, type DoorDecorator, type TypedParameterDecorator } from "@modules/platform/composition"
import type { HttpSecurityOptions } from "./http-security.options"
import type { WebhookSignatureService } from "./webhook-signature.service"

/** Metadata for doors that require an actual Origin, including the start of a cookie-authenticated flow. */
export const REQUIRE_ORIGIN_KEY = "platform.http-security.require-origin"

/** Requires an allowed Origin on mutations even before the caller has received its first cookie. */
export const RequireOrigin = (): DoorDecorator => SetMetadata(REQUIRE_ORIGIN_KEY, true)

/** Metadata for a door whose mutation comes from a page of the very host it is sent to. */
export const SAME_HOST_ORIGIN_KEY = "platform.http-security.same-host-origin"

/**
 * For a door the edge serves under many hosts, where no list of origins can be kept: a mutation is taken only from an `https` page of the host it is sent to, and
 * never with a cookie.
 */
export const SameHostOrigin = (): DoorDecorator => SetMetadata(SAME_HOST_ORIGIN_KEY, true)

/** Token of the http-security options, exported so a spec can provide it. */
export const HTTP_SECURITY_OPTIONS: unique symbol = Symbol("platform.http-security.options")

/** Token of the shared signed-webhook proof. */
export const WEBHOOK_SIGNATURE: unique symbol = Symbol("platform.http-security.webhook-signature")

/** Injects the signed-webhook proof. Parameter type: WebhookSignatureService. */
export const InjectWebhookSignature = (): TypedParameterDecorator<WebhookSignatureService> =>
    injector<WebhookSignatureService>(WEBHOOK_SIGNATURE)

/** Injects the options of the http-security capability. Parameter type: HttpSecurityOptions. */
export const InjectHttpSecurityOptions = (): TypedParameterDecorator<HttpSecurityOptions> =>
    injector<HttpSecurityOptions>(HTTP_SECURITY_OPTIONS)
