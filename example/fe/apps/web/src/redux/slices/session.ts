import { createSlice, type CaseReducer, type PayloadAction, type Reducer, type Slice } from "@reduxjs/toolkit"
import type { AuthSession } from "@/modules/auth"

/** The reader's session as the app shares it: unknown until modules/auth answers, then signed in or signed out. */
export interface SessionState {
    readonly status: "unknown" | "signed-in" | "signed-out"
    readonly session?: AuthSession
    /** The last try got no answer about the session; `status` is still what it was. */
    readonly unreachable?: boolean
    /** True while the first answer is late: the sign-in form then stands without it. */
    readonly isLate?: boolean
}

/** The reducers of the session slice. */
type SessionReducers = {
    sessionChanged: CaseReducer<SessionState, PayloadAction<AuthSession | undefined>>
    reachChanged: CaseReducer<SessionState, PayloadAction<boolean>>
    sessionLate: CaseReducer<SessionState>
}

/** The session slice as the store and the effects see it. */
type SessionSlice = Slice<SessionState, SessionReducers, "session">

const initialState: SessionState = { status: "unknown" }

/** The session slice: written only by the auth session effect (hooks/effects), read by any component through useAppSelector. */
export const sessionSlice: SessionSlice = createSlice({
    name: "session",
    initialState,
    reducers: {
        sessionChanged: (_state, action: PayloadAction<AuthSession | undefined>): SessionState =>
            action.payload === undefined ? { status: "signed-out" } : { status: "signed-in", session: action.payload },
        reachChanged: (state, action: PayloadAction<boolean>): void => {
            state.unreachable = action.payload
        },
        sessionLate: (state): void => {
            if (state.status === "unknown") state.isLate = true
        },
    },
})

/** modules/auth reported a session (or none). */
export const sessionChanged: SessionSlice["actions"]["sessionChanged"] = sessionSlice.actions.sessionChanged
/** modules/auth reported whether the back end could be reached. */
export const reachChanged: SessionSlice["actions"]["reachChanged"] = sessionSlice.actions.reachChanged
/** The first answer about the session is late. */
export const sessionLate: SessionSlice["actions"]["sessionLate"] = sessionSlice.actions.sessionLate
/** The reducer the store mounts under `session`. */
export const sessionReducer: Reducer<SessionState> = sessionSlice.reducer
