import type { Meta, StoryObj } from "@storybook/react-vite"
import * as G from "../common/index.js"
import { BellGlyph, Matrix, State, TrashGlyph, familyScope, noop } from "./fixtures.js"

const meta: Meta = { title: "Leaves/Button variant" }
export default meta
type Story = StoryObj

/** The three looks (owner 2026-11-22: "chỉ có danger, border, và primary thôi"): one primary, every other action border, a destruction danger. */
const actions = (
    <>
        <G.Button variant="primary">Save</G.Button>
        <G.Button variant="border">Cancel</G.Button>
        <G.Button>Details</G.Button>
        <G.Button variant="danger">Delete</G.Button>
        <G.Button variant="neutral">Run</G.Button>
    </>
)

const glyphActions = (
    <>
        <G.IconButton variant="primary" source={BellGlyph} label="Save notifications" />
        <G.IconButton source={BellGlyph} label="Notifications" />
        <G.IconButton label="Close" />
        <G.IconButton variant="danger" source={TrashGlyph} label="Remove row" />
    </>
)

/** Tones colour a primary only: the action of a toned notice, solid in its tone. */
const tonedPrimaries = (
    <>
        <G.Button variant="primary" tone="info">Info</G.Button>
        <G.Button variant="primary" tone="success">Success</G.Button>
        <G.Button variant="primary" tone="warning">Warning</G.Button>
        <G.Button variant="primary" tone="accent">Accent</G.Button>
    </>
)

/** A theme scope: the mode is `.dark` (or `data-theme`) on an ancestor, as HeroUI reads it; GrammarRoot takes no theme. */
const VariantMatrix = ({ scope, theme }: { readonly scope: { readonly "data-grammar-family"?: string }; readonly theme: "light" | "dark" }) => (
    <div className={theme} data-theme={theme} style={{ padding: "1rem", borderRadius: "0.75rem", background: "var(--background)", color: "var(--foreground)" }}>
    <G.GrammarRoot {...scope}>
        <Matrix>
            <State label={`${theme}: the three looks`}>{actions}{glyphActions}</State>
            <State label={`${theme}: a toned primary`}>{tonedPrimaries}</State>
            <G.TopBar position="static" brand={<G.Text>Navbar</G.Text>} actions={
                <G.IconButton source={BellGlyph} label="Navbar notifications" />
            } />
        </Matrix>
    </G.GrammarRoot>
    </div>
)

/** Every look, in both theme scopes together. */
export const EveryVariant: Story = {
  parameters: { grammar: { catalog: true } },
    render: (_, { globals }) => (
        <Matrix>
            <VariantMatrix scope={familyScope(globals)} theme="light" />
            <VariantMatrix scope={familyScope(globals)} theme="dark" />
        </Matrix>
    ),
}

/** A destruction is danger at its entry and at its confirm. */
export const DestructiveConfirmation: Story = {
    render: () => (
        <G.AlertDialog title="Delete the stored record?" description="This permanently removes the stored record."
            cancelLabel="Cancel" confirmLabel="Delete permanently" onConfirm={noop}
            trigger={<G.Button variant="danger">Delete record…</G.Button>} />
    ),
}

export const DestinationAndStates: Story = {
  parameters: { grammar: { catalog: true } },
    render: () => (
        <Matrix>
            <State label="Destinations take the same looks"><G.Button variant="primary" href="#next">Continue</G.Button><G.Button href="#back">Back</G.Button></State>
            <State label="Action state is independent of the look"><G.Button variant="primary" isPending>Saving</G.Button><G.Button isDisabled>Cancel</G.Button><G.Button isLoading>Details</G.Button></State>
        </Matrix>
    ),
}

/**
 * The neutral solid (0.64.22, owner 2026-11-30, Studio: "Chốt" is the only crimson, the card's "Chạy" is dark): a Studio session view with its one crimson
 * primary in the head and a card whose second-most-important action is the ink solid; light, then dark (the solid inverts).
 */
export const NeutralBesidePrimary: Story = {
    render: () => (
        <G.Stack gap="section">
            {(["light", "dark"] as const).map((theme) => (
                <div key={theme} className={theme} data-theme={theme} style={{ background: "var(--background)", color: "var(--foreground)", padding: 16 }}>
                    <Matrix>
                        <State label={`${theme}: the view's one crimson primary, then a card's neutral solid and its border action`} direction="column">
                            <G.Cluster gap="row" align="center">
                                <G.Text role="label.item">Phiên Studio · Bảng giá tháng 12</G.Text>
                                <G.Button variant="primary" onPress={noop}>Chốt</G.Button>
                            </G.Cluster>
                            <G.SurfaceCard label="Workflow báo giá">
                                <G.Cluster gap="inline" align="center">
                                    <G.Button variant="neutral" onPress={noop}>Chạy</G.Button>
                                    <G.Button onPress={noop}>Xem trước</G.Button>
                                </G.Cluster>
                            </G.SurfaceCard>
                        </State>
                    </Matrix>
                </div>
            ))}
        </G.Stack>
    ),
}
