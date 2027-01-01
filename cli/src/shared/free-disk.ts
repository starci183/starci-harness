import { statfsSync } from "node:fs"

/** The free space of the drive holding `path`, in MB, as this user may use it; null when the drive cannot be read. */
export const freeDiskMb = (path: string): number | null => {
    try {
        const stats = statfsSync(path)
        return Math.floor((stats.bavail * stats.bsize) / 1_048_576)
    } catch {
        return null
    }
}
