import { Inject } from "@nestjs/common"

/** Injection token of the `Monitor`. */
export const MONITOR: unique symbol = Symbol.for("@starci/monitor")

/** Injects the `Monitor`. Parameter type: Monitor. */
export const InjectMonitor = (): ParameterDecorator => Inject(MONITOR)
