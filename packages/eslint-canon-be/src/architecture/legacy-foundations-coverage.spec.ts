// proves: BE_LOGGER_REQUIRED
// proves: BE_DEFAULT_DENY
// proves: BE_INPUT_BOUNDED
// proves: BE_CONFIG_OWNER
import test from "node:test"
import { appDeclaration } from "../../fixtures/app.ts"
import { at, BE_DECLARATION, ruleTester, TYPED_ROOT } from "../../fixtures/typed/tester.ts"
import { hfsFromDeclaration } from "../lib/hfs.ts"
import { catchMustAccount } from "../api/error-handling.ts"
import { noUntypedBody } from "../auth/default-deny.ts"
import { configParsedInMain, secretCompareTimingSafe } from "./config-owner.ts"
import { noErrorWordingAsLogIdentity, noInterpolatedLogMessage } from "../ops/observability.ts"
import { authDoorStrictRateTier, inputBounded, noOffsetPagination } from "../api/input-bounds.ts"

const SERVICE = at("src/modules/domain/plan/plan.service.ts")
const CONTROLLER = at("src/features/api/plan/transport/http/create-plan.controller.ts")
const MAIN = at("apps/api/src/main.ts")
const ORDER = at("src/modules/domain/order/order.service.ts")
const REQUEST = at("src/features/api/plan/transport/http/dto/create-plan.request.ts")
const RESOLVER = at("src/features/api/identity/transport/graphql/sign-in.resolver.ts")
const LOGGING = [
    'import type { Logger } from "@modules/platform/logging/logging.port"',
    'import { OrderLogEvent } from "@modules/domain/order/order.log-events"',
    "declare const logger: Logger",
    "declare const cause: unknown",
    "",
].join("\n")
const PUBLIC_DOOR = [
    'import { Public, PublicReason } from "@modules/domain/identity"',
    'import { RateLimit, RateTier } from "@modules/platform/http-security"',
    "",
].join("\n")
const CONFIG = [
    'import { parsePlatformConfig } from "@modules/platform/config/platform.config"',
    'import { EnvSource } from "@modules/platform/config"',
    "declare const env: EnvSource",
    "",
].join("\n")

test(`\`be-logger-required\` logger valid and invalid cases`, () => {
      const hfs = hfsFromDeclaration({ ...appDeclaration("be", BE_DECLARATION) }, TYPED_ROOT)
      const tester = ruleTester({ root: TYPED_ROOT, hfs })
      tester.run("catch-must-account", catchMustAccount, {
          valid: [{ filename: SERVICE, code: "try { work() } catch (error) { throw error }" }],
          invalid: [{ filename: SERVICE, code: "try { work() } catch (error) {}", errors: [{ messageId: "empty" }] }],
      })
      tester.run("no-interpolated-log-message", noInterpolatedLogMessage, {
          valid: [{ filename: ORDER, code: LOGGING + "logger.info(OrderLogEvent.CheckoutRetried, { orderId })" }],
          invalid: [{ filename: ORDER, code: LOGGING + "logger.info(`Checkout ${orderId} failed`)", errors: [{ messageId: "notEvent" }] }],
      })
      tester.run("no-error-wording-as-log-identity", noErrorWordingAsLogIdentity, {
          valid: [{ filename: ORDER, code: LOGGING + "try { run() } catch (error) { logger.error(OrderLogEvent.CheckoutFailed, error, { code: error.code, detail: error.message }) }" }],
          invalid: [{ filename: ORDER, code: LOGGING + "try { run() } catch (error) { logger.error(OrderLogEvent.CheckoutFailed, cause, { detail: error.message }) }", errors: [{ messageId: "wordingOnly" }] }],
      })
  })

  test(`\`be-default-deny\` default deny valid and invalid cases`, () => {
      const hfs = hfsFromDeclaration({ ...appDeclaration("be", BE_DECLARATION) }, TYPED_ROOT)
      const tester = ruleTester({ root: TYPED_ROOT, hfs })
      tester.run("no-untyped-body", noUntypedBody, {
          valid: [{ filename: CONTROLLER, code: "class C { create(@Body() body: CreatePlanRequest) {} }" }],
          invalid: [{ filename: CONTROLLER, code: "class C { create(@Body() body: unknown) {} }", errors: [{ messageId: "untyped" }] }],
      })
      tester.run("secret-compare-timing-safe", secretCompareTimingSafe, {
          valid: [
              { filename: SERVICE, code: "if (timingSafeEqual(a, b)) {}" },
              { filename: SERVICE, code: "enum Kind { PlusPlusToken, MinusMinusToken } declare const op: Kind; if (op === Kind.PlusPlusToken) {}" },
          ],
          invalid: [{ filename: SERVICE, code: "if (token === expected) {}", errors: [{ messageId: "compare" }] }],
      })
  })

  test(`\`be-input-bounded\` bounded input valid and invalid cases`, () => {
      const hfs = hfsFromDeclaration({ ...appDeclaration("be", BE_DECLARATION) }, TYPED_ROOT)
      const tester = ruleTester({ root: TYPED_ROOT, hfs })
      tester.run("input-bounded", inputBounded, {
          valid: [{ filename: REQUEST, code: 'import { IsString, MaxLength } from "class-validator"\nexport class CreatePlanRequest { @IsString() @MaxLength(80) name!: string }' }],
          invalid: [{ filename: REQUEST, code: "export class CreatePlanRequest { name!: string }", errors: [{ messageId: "missing" }] }],
      })
      tester.run("no-offset-pagination", noOffsetPagination, {
          valid: [{ filename: REQUEST, code: "export class CreatePlanRequest { first!: number; after?: string }" }],
          invalid: [{ filename: REQUEST, code: "export class CreatePlanRequest { offset!: number }", errors: [{ messageId: "field" }] }],
      })
      tester.run("auth-door-strict-rate-tier", authDoorStrictRateTier, {
          valid: [{ filename: RESOLVER, code: PUBLIC_DOOR + "class R { @Public({ reason: PublicReason.AuthHandshake }) @RateLimit(RateTier.Strict) signIn() {} }" }],
          invalid: [{ filename: RESOLVER, code: PUBLIC_DOOR + "class R { @Public({ reason: PublicReason.AuthHandshake }) signIn() {} }", errors: [{ messageId: "strict", data: { reason: "AuthHandshake" } }] }],
      })
  })

  test(`\`be-config-owner\` config owner valid and invalid cases`, () => {
      const hfs = hfsFromDeclaration({ ...appDeclaration("be", BE_DECLARATION) }, TYPED_ROOT)
      const tester = ruleTester({ root: TYPED_ROOT, hfs })
      tester.run("config-parsed-in-main", configParsedInMain, {
          valid: [{ filename: MAIN, code: CONFIG + "export const options = parsePlatformConfig(env)" }],
          invalid: [{ filename: SERVICE, code: CONFIG + "export const options = parsePlatformConfig(env)", errors: [{ messageId: "parsed" }] }],
      })
  })
