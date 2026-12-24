import type { ChartRow } from "./shared.js"

// How a chart reads its rows: plain values, which a server component can read too.

/** The x value of a row as it reads on an axis. */
export const readX = <Row extends ChartRow>(row: Row, key: keyof Row & string): string | number => {
    const value: unknown = Reflect.get(row, key)
    return typeof value === "number" ? value : String(value ?? "")
}
