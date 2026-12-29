import { DomainError } from "@starci/common"

/** The codes of the test entry. */
export const JOBS_TEST_ERROR_CODES = {
    /** The address of the Redis is no `redis:` URL with a plain database number, or the key prefix is empty. */
    AddressInvalid: "JOBS_TEST_ADDRESS_INVALID",
    /** The Redis did not take the connection, or does not have the database of the address. */
    BrokerUnreachable: "JOBS_TEST_BROKER_UNREACHABLE",
    /** A loss did not name the prefix of the broker or the database of its address, so nothing was deleted. */
    LossRefused: "JOBS_TEST_LOSS_REFUSED",
    /** The queue holds no delivery that could be given up. */
    NoDelivery: "JOBS_TEST_NO_DELIVERY",
} as const

/** One code of `JOBS_TEST_ERROR_CODES`. */
export type JobsTestErrorCode = (typeof JOBS_TEST_ERROR_CODES)[keyof typeof JOBS_TEST_ERROR_CODES]

/** The coded error of the test entry. */
export class JobsTestError extends DomainError<JobsTestErrorCode> {}
