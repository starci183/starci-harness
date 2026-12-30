/** `be-webhook-scope` scope proofs share a process isolated from the original webhook type fixtures. */
// proves: BE_WEBHOOK_SCOPE
import assert from "node:assert/strict"
import test from "node:test"
import { BE_DECLARATION, TYPED_ROOT, at, ruleTester } from "../../fixtures/typed/tester.ts"
import { appDeclaration } from "../../fixtures/app.ts"
import { hfsFromDeclaration } from "../lib/hfs.ts"
import { webhookScope } from "./webhooks.ts"

const DOOR = at("src/features/webhooks/payment/transport/http/payment.webhook.ts")
const SPEC = at("src/features/webhooks/payment/transport/http/payment.webhook.spec.ts")

test("`be-webhook-scope` scope findings carry their runtime failure code", () => {
    const { intake } = webhookScope.meta.messages
    assert.ok(intake)
    assert.match(intake, /^\[BE_WEBHOOK_SCOPE\] /)
})

test(`webhook-scope: a webhook hands its delivery to the inbox, processing nothing itself`, () => {
      const hfs = hfsFromDeclaration({ ...appDeclaration("be", { ...BE_DECLARATION, patterns: ["webhooks"] }) }, TYPED_ROOT)
      const controller = at("src/features/api/payment/transport/http/payment.controller.ts")
      const module = at("src/features/webhooks/payment/transport/http/payment-http.module.ts")
      const service = at("src/modules/domain/payment/payment.service.ts")
      const imports = `import { Controller, Post, Get } from "@nestjs/common"
import { Public, PublicReason } from "@modules/domain/identity"
`
      const route = ({ verb = "Post", prefix = '"payment"', path = '"notify"', publicOptions = "{ reason: PublicReason.Health }", before = "", classMetadata = "", metadata = true } = {}) => `${imports}${before}
${classMetadata}
@Controller(${prefix})
export class PaymentController {
    ${metadata ? `@Public(${publicOptions})` : ""}
    @${verb}(${path}) receive(): void {}
}`
      const intakeError = [{ messageId: "intake" }]
      const through = (method: string) => `import { PaymentIntakeService } from "@modules/domain/payment/payment-receipt.service"
export class Door { constructor(private readonly intake: PaymentIntakeService) {} async receive(id: string): Promise<void> { await this.intake.${method}(id) } }`
      ruleTester({ root: TYPED_ROOT, hfs }).run("webhook-scope", webhookScope, {
          valid: [
              { filename: DOOR, code: route({ prefix: '"webhooks/payment"', publicOptions: "{ reason: PublicReason.SignedWebhook }" }) },
              { filename: DOOR, code: 'import { PaymentService } from "@modules/domain/payment"; export class Door { constructor(private readonly payment: PaymentService) {} async receive() { await this.payment.acceptNotification({ process: "metadata" }) } }' },
              { filename: controller, code: route({ path: '"sign-in"', publicOptions: "{ reason: PublicReason.AuthHandshake }" }) },
              { filename: controller, code: route({ path: '"events"', metadata: false }) },
              // A third-party OAuth redirect (GET callback, closed AuthHandshake reason) is not a webhook door.
              { filename: controller, code: route({ verb: "Get", path: '"callback"', publicOptions: "{ reason: PublicReason.AuthHandshake }" }) },
              { filename: controller, code: route({ verb: "Get", prefix: '"api/connections/google"', path: '"callback"', publicOptions: "{ reason: PublicReason.AuthHandshake }" }) },
              { filename: controller, code: route({ verb: "Get", prefix: '"callback"', path: '""', metadata: false, classMetadata: "@Public({ reason: PublicReason.AuthHandshake })" }) },
              { filename: controller, code: route({ verb: "Get", path: '"callback"', before: "const handshake = { reason: PublicReason.AuthHandshake } as const", publicOptions: "handshake" }) },
              { filename: controller, code: route({ before: "enum LocalReason { SignedWebhook = 'signed-webhook' }", publicOptions: "{ reason: LocalReason.SignedWebhook }" }) },
              { filename: controller, code: route({ before: "const signed = { reason: PublicReason.SignedWebhook } as const", publicOptions: "{ ...signed, reason: PublicReason.Health }" }) },
              { filename: SPEC, code: route({ path: '"webhook"', publicOptions: "{ reason: PublicReason.SignedWebhook }" }) },
              // A domain receipt port (the platform Inbox and nothing else) is the inbox record itself, even inside the receipt transaction.
              { filename: DOOR, code: through("throughReceiptPort") },
              // The module's explicit verifier array names this exact domain method symbol.
              { filename: service, code: `${imports}import "../../../features/webhooks/payment/transport/http/payment-http.module"
export class PaymentService { @Public({ reason: PublicReason.SignedWebhook }) async acceptVerifiedNotification(): Promise<void> {} }` },
              { filename: module, code: 'import { PaymentService } from "@modules/domain/payment"; export const webhookVerifiers = [PaymentService.prototype.acceptVerifiedNotification] as const' },
          ],
          invalid: [
              { filename: DOOR, code: 'import { PaymentService } from "@modules/domain/payment"; export class Door { constructor(private readonly payment: PaymentService) {} async receive() { await this.payment.acceptNotification({ process: async () => this.payment.refund("id") }) } }', errors: intakeError },
              { filename: DOOR, code: 'import { PaymentService } from "@modules/domain/payment"; export class Door { constructor(private readonly payment: PaymentService) {} async receive() { const process = async () => this.payment.refund("id"); await this.payment.acceptNotification({ process }) } }', errors: intakeError },
              // Other domain classes called in the receipt transaction still process: the Inbox plus a domain service, no Inbox, an inherited constructor.
              ...["throughProcessingReceipt", "throughBookService", "throughInheritedReceipt"].map((method) => ({ filename: DOOR, code: through(method), errors: intakeError })),
          ],
      })
  })
