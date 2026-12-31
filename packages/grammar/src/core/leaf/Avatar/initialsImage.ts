import { AVATAR_INK, AVATAR_PALETTE, avatarHue, avatarInitials } from "./identity.js"

const ENTITIES: Readonly<Record<string, string>> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&apos;" }
const escapeText = (text: string): string => text.replace(/[&<>"']/g, (char) => ENTITIES[char] ?? char)

/**
 * The avatar image: DiceBear's Initials drawing (CC0), two letters centred on a solid background, written out here. The style draws nothing but one plate
 * and one text, so the generator itself (`@dicebear/core`, about 33 KB gzipped, most of it a schema validator) is not shipped: every page with an `Avatar`
 * would load it. No network: nothing is fetched and no name leaves the page. The letters follow the initials rule, diacritics kept; the background is one
 * entry of the Grammar palette, chosen from the seed (the stable identity id, so a renamed member keeps their colour), and the letters are white, a third of the
 * plate tall: 13 on the common 40.
 */
export const avatarSvg = (name: string, seed?: string, text = avatarInitials(name)): string => {
    const plate = AVATAR_PALETTE[avatarHue(seed ?? name)] ?? AVATAR_PALETTE[0]
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" aria-hidden="true"><rect width="100" height="100" fill="${plate}"/>`
        + `<text x="50%" y="50%" font-family="system-ui" font-weight="500" font-size="33" fill="${AVATAR_INK}" text-anchor="middle" dy="11.7">${escapeText(text)}</text></svg>`
}

const cache = new Map<string, string>()

/** The same image as a data URI for an `<img>`, cached per name, seed and text. */
export const avatarDataUri = (name: string, seed?: string, text = avatarInitials(name)): string => {
    const key = `${seed ?? ""}\u0000${name}\u0000${text}`
    const hit = cache.get(key)
    if (hit !== undefined) return hit
    const uri = `data:image/svg+xml;utf8,${encodeURIComponent(avatarSvg(name, seed, text))}`
    cache.set(key, uri)
    return uri
}
