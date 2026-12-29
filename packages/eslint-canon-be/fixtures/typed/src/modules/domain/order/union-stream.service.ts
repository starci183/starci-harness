import type { Observable } from "rxjs"

/** Fixture: a union with something that is no Observable, so it is no stream read service. */
export declare class UnionStreamService {
    open(principal: { id: string }): Promise<Observable<object> | null>
    watch(principal: { id: string }): Observable<object> | string
}
