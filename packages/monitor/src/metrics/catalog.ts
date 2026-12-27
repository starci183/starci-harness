import { ERROR_SOURCES, MONITOR_PARTS, PART_OUTCOMES } from "../ports.ts"
import { define, OTHER } from "./definition.ts"
import type { LabelLists, MetricDefinition, MetricKind } from "./definition.ts"

/** The rule of a label whose values the code declares and nobody lists: the templates of the routes, the names of queues. */
export interface NameRule {
    /** Answers the value, or `other` when it has not the shape of a name the code gives. */
    readonly accepts: RegExp
    /** The most values this label ever takes; every further one is `other`. */
    readonly most: number
}

/** A metric of the package: some of its labels follow a rule in place of a list. */
export interface CatalogEntry<Kind extends MetricKind = MetricKind, Name extends string = string> {
    readonly definition: MetricDefinition<Kind>
    readonly rules: Readonly<Partial<Record<Name, NameRule>>>
}

const CODE_NAME: NameRule = { accepts: /^[a-z][a-z0-9_.:-]{0,63}$/u, most: 200 }
const FIELD: NameRule = { accepts: /^(?:Query|Mutation|Subscription)\.[_A-Za-z][_0-9A-Za-z]{0,63}$/u, most: 500 }
const ROUTE: NameRule = { accepts: /^[\x21-\x7E]{1,160}$/u, most: 500 }
const DB_NAME: NameRule = { accepts: /^[A-Za-z][A-Za-z0-9_.-]{0,63}$/u, most: 20 }
const PEER: NameRule = { accepts: CODE_NAME.accepts, most: 50 }

const isRule = (values: readonly string[] | NameRule): values is NameRule => "accepts" in values

const entry = <Kind extends MetricKind, Label extends string>(kind: Kind, name: string, help: string, labels: Readonly<Record<Label, readonly string[] | NameRule>>, buckets?: readonly number[]): CatalogEntry<Kind, Label> => {
    const lists: Record<string, readonly string[]> = {}
    const rules: Partial<Record<Label, NameRule>> = {}
    for (const label of Object.keys(labels) as Label[]) {
        const values: readonly string[] | NameRule = labels[label]
        if (isRule(values)) {
            rules[label] = values
            lists[label] = [OTHER]
        } else lists[label] = values
    }
    const checked: LabelLists = lists
    return { definition: define({ kind, name, help, labels: checked, ...(buckets === undefined ? {} : { buckets }) }, true), rules }
}

/** The methods a request is labelled with; any other one is `other`. */
export const HTTP_METHODS = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"] as const

/** The statement kinds of a database call. */
const DB_OPERATIONS = ["select", "insert", "update", "delete", "with", "begin", "start", "commit", "rollback", "savepoint", "release", "set", "lock", "listen", "unlisten", "notify", "call"] as const

/** How a call or a field ended. */
export const CALL_OUTCOMES = ["ok", "refused", "failed"] as const

/** One of `CALL_OUTCOMES`. */
export type CallOutcome = (typeof CALL_OUTCOMES)[number]

const STATUS: NameRule = { accepts: /^(?:0|[1-5]\d\d)$/u, most: 60 }

/** 5 ms to 30 s. */
const REQUEST_BUCKETS = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30]
/** 1 ms to 10 s. */
const DB_BUCKETS = [0.001, 0.0025, 0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 10]
/** 50 ms to 15 minutes. */
const PICKUP_BUCKETS = [0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30, 60, 120, 300, 900]
/** 10 ms to an hour. */
const JOB_BUCKETS = [0.01, 0.05, 0.1, 0.5, 1, 2.5, 5, 10, 30, 60, 300, 900, 3600]

/** Every metric the package makes itself. */
export const CATALOG = {
    httpDuration: entry("histogram", "http_server_request_duration_seconds", "How long a request took, by method, template of the route and status.", { method: HTTP_METHODS, route: ROUTE, status_code: STATUS }, REQUEST_BUCKETS),
    httpActive: entry("gauge", "http_server_active_requests", "Requests being answered, by method.", { method: HTTP_METHODS }),
    graphqlDuration: entry("histogram", "starci_graphql_field_duration_seconds", "How long a field of a query or mutation took, by field and how it ended.", { field: FIELD, outcome: CALL_OUTCOMES }, REQUEST_BUCKETS),
    dbDuration: entry("histogram", "db_client_operation_duration_seconds", "How long a call of the database took, by connection and kind of statement.", { db: DB_NAME, operation: DB_OPERATIONS }, DB_BUCKETS),
    dbConnections: entry("gauge", "db_client_connection_count", "Connections of the pool, by connection and state.", { db: DB_NAME, state: ["used", "idle"] }),
    dbPending: entry("gauge", "db_client_connection_pending_requests", "Callers waiting for a connection of the pool.", { db: DB_NAME }),
    outboundDuration: entry("histogram", "starci_http_client_duration_seconds", "How long a call to somebody else took, by whom, what and how it ended.", { peer: PEER, operation: CODE_NAME, outcome: CALL_OUTCOMES }, REQUEST_BUCKETS),
    errors: entry("counter", "starci_errors_total", "Faults nobody expected, by where they were seen.", { source: ERROR_SOURCES }),
    build: entry("gauge", "starci_app_build_info", "What this process runs; always 1.", { app: CODE_NAME, env: CODE_NAME, version: ROUTE, commit: ROUTE }),
    parts: entry("counter", "starci_monitor_events_total", "What the monitoring itself had to send, by part and what became of it.", { part: MONITOR_PARTS, outcome: PART_OUTCOMES }),
    vitalsLcp: entry("histogram", "web_vitals_lcp_seconds", "When the largest part of a page stood, by web app and page.", { web: CODE_NAME, page: ROUTE }, [0.5, 1, 1.5, 2, 2.5, 3, 4, 6, 10, 30]),
    vitalsInp: entry("histogram", "web_vitals_inp_seconds", "How long a page took to answer a click or a key, by web app and page.", { web: CODE_NAME, page: ROUTE }, [0.05, 0.1, 0.2, 0.3, 0.5, 0.8, 1.5, 3, 10]),
    vitalsCls: entry("histogram", "web_vitals_cls", "How much a page jumped while it loaded, by web app and page.", { web: CODE_NAME, page: ROUTE }, [0.01, 0.05, 0.1, 0.15, 0.25, 0.5, 1, 2]),
} as const

/** What the package makes of the jobs of an app. */
export const JOBS_CATALOG = {
    backlog: entry("gauge", "starci_jobs_backlog", "Jobs waiting in the broker, by queue.", { queue: CODE_NAME }),
    oldestWaiting: entry("gauge", "starci_jobs_oldest_waiting_seconds", "How long the oldest due job has waited for its first start, by queue.", { queue: CODE_NAME }),
    pickup: entry("histogram", "starci_jobs_pickup_seconds", "From a job being due to its first start, by queue.", { queue: CODE_NAME }, PICKUP_BUCKETS),
    duration: entry("histogram", "starci_jobs_duration_seconds", "How long a start of a job ran, by queue, job and how it ended.", { queue: CODE_NAME, job_type: CODE_NAME, outcome: ["done", "retried", "put-back", "parked", "lost"] }, JOB_BUCKETS),
    longRunning: entry("gauge", "starci_jobs_long_running_seconds", "How long the oldest job has run that is past twenty of its leases, by queue and job; 0 with the job `none` for a queue of the process in which no job is.", { queue: CODE_NAME, job_type: CODE_NAME }),
    retries: entry("counter", "starci_jobs_retries_total", "Starts that failed and are tried again, by queue.", { queue: CODE_NAME }),
    parked: entry("gauge", "starci_jobs_parked", "Failed jobs set aside, by queue.", { queue: CODE_NAME }),
    putBack: entry("gauge", "starci_jobs_put_back", "Jobs that wait without spending a try because what they need is full, by queue.", { queue: CODE_NAME }),
    putBackOldest: entry("gauge", "starci_jobs_put_back_oldest_seconds", "How long the one of them that waits longest has found no place at any start, by queue; absent while none waits.", { queue: CODE_NAME }),
    leaseLost: entry("counter", "starci_jobs_lease_lost_total", "Starts whose job was taken over by another worker, by queue.", { queue: CODE_NAME }),
    outboxPending: entry("gauge", "starci_outbox_pending", "Jobs written and not yet handed to the broker, by queue.", { queue: CODE_NAME }),
    outboxOldest: entry("gauge", "starci_outbox_oldest_seconds", "How long the oldest due job has not been handed to the broker, by queue.", { queue: CODE_NAME }),
    scheduleSuccess: entry("gauge", "starci_schedule_last_success_timestamp_seconds", "When a schedule last succeeded, in Unix seconds.", { schedule: CODE_NAME }),
    scheduleInterval: entry("gauge", "starci_schedule_interval_seconds", "How often a schedule is due.", { schedule: CODE_NAME }),
} as const

/** What the package makes of the events of an app. */
export const BUS_CATALOG = {
    pending: entry("gauge", "starci_bus_pending", "Events not yet handled, by consumer.", { consumer: CODE_NAME }),
    parked: entry("gauge", "starci_bus_parked", "Events set aside after they failed, by consumer.", { consumer: CODE_NAME }),
    redelivered: entry("counter", "starci_bus_redelivered_total", "Events that failed and came again, by consumer.", { consumer: CODE_NAME }),
} as const
