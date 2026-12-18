"use client"

import type { ReactNode } from "react"
import { IconTile } from "./leaf/IconTile/index.js"

/** The state a step is in. The mark is decorative: the app says the state in words too (title or meta). */
export type StepState = "done" | "current" | "problem" | "todo"

/** The step at the start of a row: its state and, for a number, its position. */
export type StepLeading = { readonly state: StepState; readonly position?: number }

/**
 * The step mark of a setup checklist or a step disclosure (the status-mark rule, case 1 "how far along is it?"):
 * composes `IconTile` at size `item` (20px) for every state (A13-02).
 */
export const StepMark = ({ state, position, isLoading = false }: { readonly state: StepState; readonly position?: number | undefined; readonly isLoading?: boolean }): ReactNode => (
    <span className="starci-core-accordion-step" data-grammar-step-state={isLoading ? "todo" : state} aria-hidden="true">
        {isLoading ? null
            : state === "done" ? <IconTile state="done" size="item" />
            : state === "problem" ? <IconTile state="error" size="item" />
            : state === "current" ? (position !== undefined ? <IconTile step={position} progress="current" /> : <IconTile state="running" size="item" />)
            : position !== undefined ? <IconTile step={position} progress="todo" /> : <IconTile state="notRun" size="item" />}
    </span>
)
