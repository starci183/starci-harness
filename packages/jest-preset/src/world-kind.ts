import type { Test } from "jest-runner"

/** The project name of a test (`integration`, `e2e`, `contract`, `unit`). */
export const kindOf = (test: Test): string => {
  const name: unknown = test.context.config.displayName
  if (typeof name === "object" && name !== null && "name" in name && typeof name.name === "string") return name.name
  return typeof name === "string" ? name : ""
}
