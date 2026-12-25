import { QUEUE_OUTBOX, type QueueOutbox } from "@starci/jobs"
import { injector, type TypedParameterDecorator } from "@modules/platform/composition"

/** Injects the outbox a producer writes its jobs to, in the transaction of its caller. Parameter type: QueueOutbox. */
export const InjectQueueOutbox = (): TypedParameterDecorator<QueueOutbox> => injector<QueueOutbox>(QUEUE_OUTBOX)
