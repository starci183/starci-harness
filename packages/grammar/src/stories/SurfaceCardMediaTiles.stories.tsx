import type { Meta, StoryObj } from "@storybook/react-vite"
import { userEvent, within } from "storybook/test"
import * as G from "../common/index.js"
import type { ItemMenu, TileData, TilePoster } from "../core/surfaceCardData.js"
import { Matrix, State, noop, placeholderImage } from "./fixtures.js"

const meta: Meta = { title: "Surfaces/Media tiles" }
export default meta
type Story = StoryObj

const mediaTile = (name: string, poster: TilePoster, canEdit = true, busy = false): TileData => {
    const menu: ItemMenu = {
        label: `More actions for ${name}`,
        entries: [
            { id: "duplicate", label: "Duplicate", isDisabled: busy, onAction: noop },
            { id: "archive", label: "Archive", tone: "danger", isDisabled: busy || name === "Archived", onAction: noop },
        ],
    }
    return {
        name,
        poster,
        badges: [
            { label: "Ready", tone: "success" },
            { label: "Awareness", tone: "neutral" },
            { label: "Landscape", tone: "neutral" },
        ],
        facts: "12 scenes · 1 min 24 sec · Updated today",
        action: { label: `Open ${name}`, href: `#${encodeURIComponent(name)}` },
        ...(canEdit ? { menu } : {}),
    }
}

const poster: TilePoster = { image: { src: placeholderImage("Preview"), alt: "Video preview" }, aspect: "landscape", fit: "contain" }
const missingPoster: TilePoster = { absence: "No poster available", aspect: "landscape" }

export const MediaPeers: Story = {
    render: () => (
        <G.Grid kind="cards" columns={3}>
            <G.SurfaceCard kind="tile" {...mediaTile("Launch", poster)} />
            <G.SurfaceCard kind="tile" {...mediaTile("Read only", missingPoster, false)} />
            <G.SurfaceCard kind="tile" {...mediaTile("Busy", poster, true, true)} />
        </G.Grid>
    ),
    play: async ({ canvasElement }) => {
        const canvas = within(canvasElement)
        await userEvent.click(canvas.getByRole("button", { name: "More actions for Busy" }))
        await userEvent.keyboard("{Escape}")
    },
}

const BLEED_ASPECTS = ["landscape", "square", "portrait"] as const
const bleedTile = (name: string, base: TilePoster, extra: Partial<TileData> = {}): TileData => ({
    name,
    poster: { ...base, bleed: true },
    badges: [{ label: "Ready", tone: "success" }],
    facts: "120.000 d",
    figure: "120.000 d",
    action: { label: "Add", press: noop },
    ...extra,
} as TileData)

/** A product picture is full-bleed: flush to the card's top and side edges, clipped by its corners; every aspect and fit, absence, loading, groundTone, a tile grid. */
export const BleedPosters: Story = {
    render: () => (
        <Matrix maxWidth={1000}>
            <State label="every aspect, fit cover and contain" direction="column">
                <div data-story-bleed="aspects">
                    <G.Grid kind="cards" size="tile" columns={3} gap="inline">
                        {BLEED_ASPECTS.flatMap((aspect) => (["cover", "contain"] as const).map((fit) => (
                            <G.SurfaceCard key={`${aspect}-${fit}`} kind="tile" {...bleedTile(`${aspect} ${fit}`, { image: { src: placeholderImage(aspect), alt: aspect }, aspect, fit })} />
                        )))}
                    </G.Grid>
                </div>
            </State>
            <State label="absence, loading and groundTone" direction="column">
                <div data-story-bleed="states">
                    <G.Grid kind="cards" size="tile" columns={3} gap="inline">
                        <G.SurfaceCard kind="tile" {...bleedTile("No picture", { absence: "No picture" })} />
                        <G.SurfaceCard kind="tile" {...bleedTile("Loading", { absence: "No picture" })} isLoading />
                        <G.SurfaceCard kind="tile" {...bleedTile("Sold out", { image: { src: placeholderImage("Sold out"), alt: "Sold out" }, aspect: "square" }, { groundTone: "danger" })} />
                    </G.Grid>
                </div>
            </State>
        </Matrix>
    ),
}

const sameTile = mediaTile("A long media title that keeps all of its words", missingPoster)

export const InitialLoading: Story = {
    render: () => (
        <Matrix maxWidth={960}>
            <State label="Ready" direction="column"><G.Grid kind="cards" columns={3}><G.SurfaceCard kind="tile" {...sameTile} /></G.Grid></State>
            <State label="Loading" direction="column"><G.Grid kind="cards" columns={3}><G.SurfaceCard kind="tile" {...sameTile} isLoading /></G.Grid></State>
        </Matrix>
    ),
}

/** 0.64.47: a provider tile: logo, one-line name and, under it, the status (dot and muted words); the whole tile is the link, no foot. */
export const ProviderStatusTiles: Story = {
    render: () => (
        <G.Grid kind="cards" size="tile" columns={3} gap="inline">
            <G.SurfaceCard kind="tile" name="Meta (Facebook, Instagram)" mark={{ avatar: { name: "Meta", seed: "meta", kind: "logo" } }} byline="Trang Facebook, Instagram" status={{ label: "1 tài khoản · Lỗi", tone: "danger" }} wholeAction={{ kind: "link", label: "Meta (Facebook, Instagram)", href: "#meta" }} />
            <G.SurfaceCard kind="tile" name="Telegram" mark={{ avatar: { name: "Telegram", seed: "telegram", kind: "logo" } }} byline="Bot chat" status={{ label: "2 tài khoản", tone: "success" }} wholeAction={{ kind: "link", label: "Telegram", href: "#telegram" }} />
            <G.SurfaceCard kind="tile" name="Zalo Official Account" mark={{ avatar: { name: "Zalo", seed: "zalo", kind: "logo" } }} byline="Tin nhắn Zalo" status={{ label: "Chưa kết nối", tone: "neutral" }} wholeAction={{ kind: "link", label: "Zalo Official Account", href: "#zalo" }} />
        </G.Grid>
    ),
}
