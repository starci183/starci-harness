import type { Observable } from "rxjs"

/** Fixture: a stream read service that checks the reader's right before the stream opens, so one method answers a Promise of the stream. */
export declare class CheckedStreamService {
    open(principal: { id: string }, room: string, after?: string): Promise<Observable<object>>
    replay(principal: { id: string }): Observable<object>
}
