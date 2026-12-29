/**
 * What a test world may do to the broker of `@starci/jobs`, without a queue library of its own. For test code only: these calls lose, move and remove deliveries.
 * Every call opens what it needs and closes it before it answers or throws.
 */
export { delayedDeliveryIds, giveUpDelivery, loseBroker, promoteDueDeliveries } from "./testing.broker.ts"
export type { BrokerLoss, ConnectedWorker, DeliveryCounts, DeliveryState, DueDeliveries, HeldDelivery, HeldSchedule, TestBroker, TestDelivery, TestSchedule } from "./testing.contracts.ts"
export { JOBS_TEST_ERROR_CODES, JobsTestError } from "./testing.errors.ts"
export type { JobsTestErrorCode } from "./testing.errors.ts"
export { addDelivery, deliveryCounts, deliveryState, endDeliveryLocks, findDelivery, pauseQueue, removeDelivery, removeQueue, removeSchedule, resumeQueue, schedulesOf, setSchedule, workersOf } from "./testing.queue.ts"
