import { Observable } from "rxjs"
import { JOBS_ERROR_CODES, JobsError } from "../errors.ts"
import type { JobsHost } from "../host.ts"
import { JOBS_LOG_EVENTS } from "../jobs/jobs.log-events.ts"
import type { JobsStore } from "../schema-version.ts"
import type { JobFollowAccess, JobFollowMessage, JobFollowRequest, JobFrameHub } from "./live.contracts.ts"
import { assertFollowable, readFollowed } from "./live.reader.ts"
import { JobStream } from "./live.stream.ts"
import { frameTopic } from "./live.topic.ts"

/** How long the app may take to say whether somebody may follow. */
const ACCESS_WITHIN_MS = 5000

/** Where a door follows jobs. */
export interface JobFollow {
    /**
     * For the guard of the door, which refuses before the stream begins: throws `JOBS_FOLLOW_REFUSED` when the app says no, throws, does not answer in time or named no `followAccess`, and
     * `JOBS_FOLLOW_INVALID` for no chain, for more than 20 and for one nobody can follow.
     */
    assertMayFollow(request: JobFollowRequest): Promise<void>
    /**
     * For the handler: where the jobs of the chains stand, and each change of them until the client leaves or may follow them no more. It asks for access itself, before it reads anything. The
     * stream begins when somebody subscribes.
     */
    follow(request: JobFollowRequest): Promise<Observable<JobFollowMessage>>
}

/** Follows jobs for the clients of this process. */
export class JobFollowService implements JobFollow {
    readonly #store: JobsStore
    readonly #host: JobsHost
    readonly #hub: JobFrameHub | undefined
    readonly #access: JobFollowAccess | undefined
    readonly #open = new Set<JobStream>()

    constructor(store: JobsStore, host: JobsHost, { hub, access }: { readonly hub?: JobFrameHub | undefined; readonly access?: JobFollowAccess | undefined }) {
        this.#store = store
        this.#host = host
        this.#hub = hub
        this.#access = access
    }

    async assertMayFollow(request: JobFollowRequest): Promise<void> {
        assertFollowable(request)
        if (!(await this.#mayFollow(request))) throw new JobsError({ code: JOBS_ERROR_CODES.FollowRefused })
    }

    async follow({ caller, principalId, roots }: JobFollowRequest): Promise<Observable<JobFollowMessage>> {
        // the list as it was asked for: who holds it could change it while the stream is open
        const request: JobFollowRequest = { caller, principalId, roots: [...new Set(roots)] }
        await this.assertMayFollow(request)
        return new Observable((out) => {
            const stream = new JobStream({
                topics: request.roots.map((root) => frameTopic({ principalId, root })),
                hub: this.#hub,
                host: this.#host,
                read: () => readFollowed(this.#store, request),
                allowed: () => this.#mayFollow(request),
                out,
            })
            this.#open.add(stream)
            stream.open()
            return () => {
                this.#open.delete(stream)
                stream.close()
            }
        })
    }

    /** Ends the open streams, so that a process that stops does not wait for its clients. */
    beforeApplicationShutdown(): void {
        for (const stream of [...this.#open]) stream.end()
    }

    /** The word of the app; whatever is no clear yes in time is a no. */
    async #mayFollow(request: JobFollowRequest): Promise<boolean> {
        const access = this.#access
        const { logger, timer } = this.#host
        if (access === undefined) {
            logger.error(JOBS_LOG_EVENTS.FollowAccessMissing, new Error("Name `followAccess` at JobsModule.register of this process: the token of a provider that implements `JobFollowAccess`. Until then nobody may follow a job."))
            return false
        }
        let cancel = (): void => undefined
        const late = new Promise<never>((_resolve, reject) => {
            cancel = timer.schedule(() => { reject(new Error(`no answer in ${String(ACCESS_WITHIN_MS)} ms`)) }, ACCESS_WITHIN_MS)
        })
        try {
            const answer: unknown = await Promise.race([Promise.resolve().then(() => access.mayFollow(request)), late])
            return answer === true
        } catch (cause) {
            logger.error(JOBS_LOG_EVENTS.FollowAccessFailed, cause)
            return false
        } finally {
            cancel()
        }
    }
}
