---
slots: [be.feature.webhooks, be.feature.webhooks.http, be.feature.webhooks.dto]
---
# Provider webhooks

How a delivery a provider POSTs is received (a third-party OAuth redirect, a public GET with the auth-handshake reason
off the webhook paths, is not a webhook door): one public door that proves the delivery first and hands it to one domain
intake, which records it durably; a job processes it after commit (verify, record, job). The inbox claim is
BE-IDEMPOTENCY-1; the provider's signing scheme, callback setup and live proof come from the research of its integration
(PROJECT-WORK-4 in [project/work.md](../../project/work.md)).

## BE-WEBHOOK-1 A webhook is a kind folder with one door, its module and its spec

`features/webhooks/<provider>/` holds `index.ts` (exporting the HTTP module) and `transport/http/` with
`<provider>-http.module.ts` and its definition and options, the door `<provider>.webhook.ts`, its spec
`<provider>.webhook.spec.ts` and an optional `dto/`. No application layer, handler or bus. Only an api app composes
it, and the app boots with `rawBody: true`.

Why: a webhook is a caller we do not control; one shape makes every signed public door and its proof findable.

Enforced by: `webhook-shape` (R182), `slot-undeclared` (R01), `unit-test-colocated` (R47).

## BE-WEBHOOK-2 The door verifies first, then makes one intake call

A provider family can share one door when the verified account selects its reply. The door is one `@Controller` with one `@Post` (and at most one `@Get` challenge), each
`@Public({ reason: PublicReason.SignedWebhook })` and `@RateLimit(RateTier.Strict)`. Its first statement is the
verification: `WebhookSignatureService.verify(...)` of `platform/http-security`, or a domain verifier (a service whose
class ends in `Verifier`, or a method the HTTP module names in `export const webhookVerifiers =
[Service.prototype.method] as const`), awaited when async. Then exactly one domain intake call with the raw body and the
proof headers. No branch, loop, `try`, parse or bus; the POST can forward the typed result of its module-declared combined verifier without transformation, return nothing or return the file's
`export const PROVIDER_ACK = { ... } as const`; the GET returns only its verifier's challenge result.

Why: the signature is the authentication of a public door; making it the first statement removes every path that
skips it.

```ts
/** Answers 200 with the provider's acknowledgement; a repeated delivery gets the same answer without being applied. */
@Post()
@HttpCode(HttpStatus.OK)
@Public({ reason: PublicReason.SignedWebhook })
@RateLimit(RateTier.Strict)
async receive(
    @Req() request: RawBodyRequest<Request>,
    @Headers("authorization") authorization: string | undefined,
): Promise<typeof PROVIDER_ACK> {
    this.settlement.verifyDelivery(authorization)
    await this.settlement.acceptDelivery({ authorization, rawBody: request.rawBody })
    return PROVIDER_ACK
}
```

Enforced by: `webhook-shape`, `webhook-verify-first`, `webhook-scope` (R182, R183, R263), `feature-thin` (R203),
`auth-door-strict-rate-tier` (R42).

## BE-WEBHOOK-3 The intake records the receipt; a job processes it after commit

The domain intake parses the raw body through its owner's guard, then in one transaction claims `(source, deliveryId)`
with the provider's stable delivery id and the receipt insert (`inbox.claimRow(source, id, manager, { entity, row })` of the `EntityInbox`, which answers the receipt id),
returns on a duplicate, and enqueues the processing job with the same manager (`outbox.write(manager, QUEUE, { deliveryId },
{ dedupeKey })`). No processing, provider call or bus dispatch runs in the receipt transaction: a call on a domain receipt port (a domain
class over the platform ports with the platform `Inbox`) there is the inbox record, any other service or bus call is
processing; the job's service reads
the committed receipt and does the work.

Why: the receipt and the job commit together, so a crash neither loses nor doubles a delivery, and a slow effect stays
out of the provider's request.

An app whose receipt is a row of its own store, written once under a unique key, declares that method as a receipt port in hfs.json
`sides.be.receiptPorts`: `{ "class": "<its class>", "method": "<its method>", "repeat": "false" | "undefined", "reason": "<what it writes and
what makes a delivery a repeat>" }`. The method takes the transaction's manager as its first argument and answers a repeat exactly as the
platform Inbox does: `false` (like `claim`) or `undefined` (like `claimRow`). The intake then calls it under the contract of the Inbox claim,
which `webhook-inbox-key` holds call by call: it is the first await inside the receipt transaction, on that transaction's own manager; at
least one of its other arguments comes from the delivery (a parameter of the intake, directly or through `const` bindings; a literal is no
key); its arguments hold no call, so what they need is bound by a `const` before it; and the next statement returns on the declared repeat
answer. Only the declared method is the record: another method of that class, or a class the declaration does not name, is processing inside
the receipt transaction and no claim.

A delivery that carries several keyed events declares its port with `"many": true` in place of `repeat`: `{ "class": "<its class>",
"method": "<its method>", "many": true, "reason": "<what it writes and what makes an event a repeat>" }`; an entry gives `repeat` or `many`,
never both. The method takes the transaction's manager first and the delivery that carries the events, writes each event once under its
unique key, and answers the list of the new events only, so a repeated delivery answers the empty list. The call holds the same contract up
to its answer (first await inside the receipt transaction, that transaction's manager, an argument from the delivery, no call inside its
arguments); the callback may end by returning the awaited receipt outcome directly. When processing new events, the answer is bound to one `const` name, and every later statement of the receipt transaction is
`for (const event of <that name>) { ... }`: no `for await`, no other iterable (not the delivery's events, not a copy or slice of the answer),
no statement between, after or instead of the loops, and no loop body reads the intake's parameters, the bindings made before the claim,
the answer list itself or `arguments`; the loop reads its own bindings and the transaction's manager. The handoff half judges the loop body as
the rest of the transaction: a domain or bus call there is processing.

The rule proves the shape of the call, not what the declared method does: that it really writes once under a unique key, and in the many form
answers only the events it wrote, is the app's own spec to hold, named in the concept that declares the port.

Enforced by: `inbox-dedupe-required`, `webhook-inbox-key` (R80, R263), `outbox-write-tx` (R152).

## BE-WEBHOOK-4 Three behaviours are proven against a signing fake

An app declaring `webhooks` proves `bad-signature-is-refused`, `replay-is-refused` and
`accepted-delivery-publishes-once` in specs titled `webhooks/<scenario>: ...` (integration), the fake signing
as the provider documents with a test secret. The door's spec covers the verify-then-intake order with a double of the
intake; a combined verify-and-record method proves the refusal in its service spec.

Why: the door has no logic; the risk is the wiring: raw body, headers, the real scheme and the transaction behind the
intake.

Enforced by: R155.
