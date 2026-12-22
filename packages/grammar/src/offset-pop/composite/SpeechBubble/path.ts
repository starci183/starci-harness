/** The outline of a speech bubble in its own box, one SVG path per voice. The tail is part of the outline, so the ink never crosses it. */

export type SpeechVoice = "say" | "think" | "shout" | "whisper"

const point = (x: number, y: number): string => `${x.toFixed(1)},${y.toFixed(1)}`

/** A spiky burst: an edge every ~30 units gets one spike; the spike nearest the speaker grows into the tail. */
const shoutPath = (width: number, height: number, tail: number | null): string => {
    const points: Array<readonly [number, number]> = []
    const edge = (x1: number, y1: number, x2: number, y2: number, outX: number, outY: number) => {
        const count = Math.max(1, Math.round(Math.hypot(x2 - x1, y2 - y1) / 30))
        for (let index = 0; index < count; index += 1) {
            const from = index / count
            const middle = (index + 0.5) / count
            const spike = 6 + ((index * 7) % 3) * 2
            points.push([x1 + (x2 - x1) * from, y1 + (y2 - y1) * from])
            points.push([x1 + (x2 - x1) * middle + outX * spike, y1 + (y2 - y1) * middle + outY * spike])
        }
    }
    edge(2, 2, width - 2, 2, 0, -1)
    edge(width - 2, 2, width - 2, height - 2, 1, 0)
    edge(width - 2, height - 2, 2, height - 2, 0, 1)
    edge(2, height - 2, 2, 2, -1, 0)
    if (tail !== null) {
        const toX = tail < 0 ? width - 34 : 34
        let best = -1
        let distance = Number.POSITIVE_INFINITY
        points.forEach(([x, y], index) => {
            if (y > height - 2 && Math.abs(x - toX) < distance) {
                distance = Math.abs(x - toX)
                best = index
            }
        })
        if (best >= 0) points[best] = [tail < 0 ? width - 10 : 10, height + 20]
    }
    return `M${points.map(([x, y]) => point(x, y)).join("L")}Z`
}

/** A cloud: arcs around the box, and two small bubbles going down to the speaker. */
const thinkPath = (width: number, height: number, tail: number | null): string => {
    const radius = Math.min(20, height / 2)
    const across = Math.max(2, Math.round((width - 2 * radius) / 34))
    const down = Math.max(1, Math.round((height - 2 * radius) / 30))
    const points: Array<readonly [number, number]> = []
    for (let index = 0; index < across; index += 1) points.push([radius + ((width - 2 * radius) * index) / across, 0])
    points.push([width - radius, 0])
    for (let index = 0; index < down; index += 1) points.push([width, radius + ((height - 2 * radius) * index) / down])
    points.push([width, height - radius])
    for (let index = 0; index < across; index += 1) points.push([width - radius - ((width - 2 * radius) * index) / across, height])
    points.push([radius, height])
    for (let index = 0; index < down; index += 1) points.push([0, height - radius - ((height - 2 * radius) * index) / down])
    points.push([0, radius])
    const clean = points.filter(([x, y], index) => {
        const [nextX, nextY] = points[(index + 1) % points.length] ?? [x, y]
        return Math.hypot(x - nextX, y - nextY) > 4
    })
    const [startX, startY] = clean[0] ?? [0, 0]
    let path = `M${point(startX, startY)}`
    for (let index = 1; index <= clean.length; index += 1) {
        const [fromX, fromY] = clean[index - 1] ?? [0, 0]
        const [toX, toY] = clean[index % clean.length] ?? [0, 0]
        const arc = (Math.hypot(fromX - toX, fromY - toY) * 0.62).toFixed(1)
        path += `A${arc} ${arc} 0 0 1 ${point(toX, toY)}`
    }
    path += "Z"
    if (tail !== null) {
        const circle = (x: number, y: number, size: number) => `M${point(x - size, y)}a${size} ${size} 0 1 0 ${2 * size} 0a${size} ${size} 0 1 0 ${-2 * size} 0`
        const at = (x: number) => (tail < 0 ? width - x : x)
        path += circle(at(22), height + 16, 6) + circle(at(11), height + 26, 3.5)
    }
    return path
}

/** A round box with a curved tail on the speaker's side. */
const roundPath = (width: number, height: number, tail: number | null): string => {
    const radius = Math.min(20, height / 2)
    let path = `M${radius},0H${width - radius}Q${width},0 ${width},${radius}V${height - radius}Q${width},${height} ${width - radius},${height}`
    if (tail === null) path += `H${radius}`
    else if (tail > 0) path += `H40Q32,${height + 10} 11,${height + 16}Q22,${height + 8} 20,${height}H${radius}`
    else path += `H${width - 20}Q${width - 22},${height + 8} ${width - 11},${height + 16}Q${width - 32},${height + 10} ${width - 40},${height}H${radius}`
    return `${path}Q0,${height} 0,${height - radius}V${radius}Q0,0 ${radius},0Z`
}

/** The path of one voice. `side` is the speaker's side in a left-to-right box (RTL mirrors the drawing in CSS). */
export const speechPath = (voice: SpeechVoice, width: number, height: number, side: "start" | "end", hasTail: boolean): string => {
    const tail = !hasTail ? null : side === "end" ? -1 : 1
    if (voice === "shout") return shoutPath(width, height, tail)
    if (voice === "think") return thinkPath(width, height, tail)
    return roundPath(width, height, tail)
}
