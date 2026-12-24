// How a video's time is written: plain values, which a server component can read too.

/** Formats a time in seconds as `m:ss` (or `h:mm:ss` when at least one hour). */
export const formatVideoTime = (seconds: number): string => {
    if (!Number.isFinite(seconds) || seconds < 0) return "0:00"
    const total = Math.floor(seconds)
    const hours = Math.floor(total / 3600)
    const minutes = Math.floor((total % 3600) / 60)
    const secs = total % 60
    const paddedSecs = secs < 10 ? `0${String(secs)}` : String(secs)
    if (hours > 0) {
        const paddedMins = minutes < 10 ? `0${String(minutes)}` : String(minutes)
        return `${String(hours)}:${paddedMins}:${paddedSecs}`
    }
    return `${String(minutes)}:${paddedSecs}`
}
