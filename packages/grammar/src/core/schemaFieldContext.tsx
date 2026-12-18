"use client"

import { createContext, useContext, type ReactNode } from "react"

/** Field state published by `SchemaForm` so child inputs own their own state paint without ancestor overrides (Law 7). */
export type SchemaFieldState = "writing" | "proposed" | "missing" | "edited" | "ready"

export const SchemaFieldStateContext = createContext<SchemaFieldState | null>(null)

export const SchemaFieldStateScope = ({
    state,
    children,
}: {
    readonly state: SchemaFieldState
    readonly children: ReactNode
}) => <SchemaFieldStateContext.Provider value={state}>{children}</SchemaFieldStateContext.Provider>

export const useSchemaFieldState = (): SchemaFieldState | null => useContext(SchemaFieldStateContext)
