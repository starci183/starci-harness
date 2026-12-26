import type { OutsideReads } from "@starci/jobs"

/** Fixture: a mail box port that declares its reads with the marker of `@starci/jobs`. */
export interface PackageBox extends OutsideReads<"status"> {
    status(id: string): Promise<string>
    send(to: string): Promise<void>
}
