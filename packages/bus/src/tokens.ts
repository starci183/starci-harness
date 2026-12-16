import { Inject } from "@nestjs/common"

/** Injection token for the `MessageBus` port. */
export const BUS: unique symbol = Symbol.for("@starci/bus/port")

/** Injection token for the active `MessageTransportAdapter` when `outboxOnly` is false. */
export const BUS_TRANSPORT: unique symbol = Symbol.for("@starci/bus/transport")

/** Parameter decorator that injects the `MessageBus` port under the `BUS` token. */
export const InjectBus = (): ParameterDecorator => Inject(BUS)
