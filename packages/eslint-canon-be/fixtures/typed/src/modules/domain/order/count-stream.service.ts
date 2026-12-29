import type { Observable } from "rxjs"

/** Fixture: one method answers a Promise of something that is no stream, so it is no stream read service. */
export declare class CountStreamService {
    open(principal: { id: string }): Promise<Observable<object>>
    count(principal: { id: string }): Promise<number>
}
