import type { Meta, StoryObj } from "@storybook/react-vite"
import { parseDate, parseTime } from "@internationalized/date"
import * as G from "../common/index.js"

const meta: Meta = { title: "Forms/Surface defaults" }
export default meta

type Story = StoryObj

const options = [
    { id: "personal", label: "Personal" },
    { id: "team", label: "Team" },
]
const choices = [
    { value: "email", label: "Email" },
    { value: "push", label: "Push" },
]

const BOX = ":is(.input, .input-group, .textarea, .search-field__group, .number-field__group, .date-input-group, .input-otp__slot, .select__trigger, .combo-box__input-group, .starci-core-pressable-field)"
const paint = (element: Element): string => getComputedStyle(element).backgroundColor
const isClear = (color: string): boolean => color === "transparent" || /(?:,\s*0|\/\s*0)\)$/.test(color)

/** The nearest painted ground an element stands on. */
const groundOf = (element: Element): string => {
    for (let host = element.parentElement; host !== null; host = host.parentElement) if (!isClear(paint(host))) return paint(host)
    return "rgb(255, 255, 255)"
}

/** The layers that may carry a field's paint: the box, or its own parts (a combo box's input, a number field's three boxes). */
const layersOf = (box: Element): readonly Element[] => box.matches(".combo-box__input-group, .number-field__group") ? [box, ...box.children] : [box]
const parts = (layer: Element, ground: string): boolean => (!isClear(paint(layer)) && paint(layer) !== ground) || parseFloat(getComputedStyle(layer).borderTopWidth) > 0

/** Every field box parts from its ground by its fill or its line: a white field on a white card is refused (0.64.123, owner 2026-12-23). */
const fieldsPart = (root: ParentNode, where: string, least: number): void => {
    const boxes = [...root.querySelectorAll(BOX)].filter((box) => box.getBoundingClientRect().height > 0 && box.parentElement?.closest(BOX) === null)
    if (boxes.length < least) throw new Error(`${where}: ${String(boxes.length)} field boxes, expected ${String(least)} or more`)
    const lost = boxes.filter((box) => !layersOf(box).some((layer) => parts(layer, groundOf(box))))
    if (lost.length > 0) throw new Error(`${where}: ${lost.map((box) => `${box.className} ${paint(box)}`).join("; ").slice(0, 400)} on its own ground`)
}
const settle = (ms: number): Promise<void> => new Promise((done) => { setTimeout(done, ms) })

/** Omitted variants follow painted surfaces; unpainted containers inherit their parent layer. */
const Fields = ({ prefix }: { readonly prefix: string }) => (
    <div style={{ display: "grid", gap: "1rem" }}>
        <G.Input id={`${prefix}-name`} name={`${prefix}-name`} label="Display name" />
        <G.SearchField label="Search conversations" clearLabel="Clear search" />
        <G.Select label="Workspace" options={options} />
        <G.Checkbox label="Remember this workspace" />
        <G.PressableField label="Find a workspace" placeholder="Choose a workspace" />
        <G.OtpInput id={`${prefix}-code`} name={`${prefix}-code`} label="Verification code" />
    </div>
)

export const LayerDefaults: Story = {
    render: () => (
        <div style={{ display: "grid", gap: "2rem", maxWidth: "64rem", gridTemplateColumns: "repeat(auto-fit, minmax(16rem, 1fr))" }}>
            <section>
                <G.Heading level={2}>Page defaults: primary</G.Heading>
                <Fields prefix="page" />
            </section>
            <G.SurfaceCard label="Bounded surface: secondary">
                <Fields prefix="bounded" />
            </G.SurfaceCard>
        </div>
    ),
    play: ({ canvasElement }) => { fieldsPart(canvasElement, "page and card", 8) },
}

export const EveryNestedField: Story = {
    render: () => (
        <div style={{ maxWidth: "28rem" }}>
            <G.SurfaceCard label="All fields inherit secondary">
                <div style={{ display: "grid", gap: "1rem" }}>
                    <Fields prefix="all" />
                    <G.Textarea label="About the group" rows={3} />
                    <G.NumberField label="Member limit" defaultValue={8} />
                    <G.DateField label="Start date" defaultValue={parseDate("2026-10-25")} />
                    <G.TimeField label="Meeting time" defaultValue={parseTime("09:30")} />
                    <G.DatePicker label="Reminder date" />
                    <G.DateRangePicker label="Availability" />
                    <G.ComboBox label="Conversation" options={options} />
                    <G.CheckboxGroup label="Notifications" options={choices} />
                    <G.RadioGroup label="Digest channel" options={choices} />
                    <G.SearchField label="Loading search" isLoading />
                    <G.NumberField label="Loading member limit" isLoading />
                    <G.Textarea label="Loading description" isLoading />
                </div>
            </G.SurfaceCard>
        </div>
    ),
    play: ({ canvasElement }) => { fieldsPart(canvasElement, "card", 11) },
}

export const PanelsAndOverlays: Story = {
    render: () => (
        <div style={{ display: "grid", gap: "2rem", maxWidth: "42rem" }}>
            <G.Sidebar label="Workspace navigation" groups={[]} header={<G.SearchField label="Search sidebar" />} />
            <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem" }}>
                <G.Dialog title="Edit conversation" closeLabel="Close dialog" trigger={<G.Button variant="border">Open dialog</G.Button>}>
                    <Fields prefix="dialog" />
                </G.Dialog>
                <G.Drawer title="Conversation details" closeLabel="Close drawer" trigger={<G.Button variant="border">Open drawer</G.Button>}>
                    <Fields prefix="drawer" />
                </G.Drawer>
                <G.Popover title="Find conversations" trigger={<G.Button variant="border">Open popover</G.Button>}>
                    <Fields prefix="popover" />
                </G.Popover>
            </div>
        </div>
    ),
    play: async ({ canvasElement }) => {
        for (const [name, host] of [["Open dialog", ".starci-core-dialog"], ["Open drawer", ".starci-core-drawer"], ["Open popover", ".starci-core-popover"]] as const) {
            const trigger = [...canvasElement.querySelectorAll("button")].find((button) => button.textContent === name)
            trigger?.click()
            await settle(700)
            const opened = document.querySelector(host)
            if (opened === null) throw new Error(`${name}: nothing opened`)
            fieldsPart(opened, name, 4)
            const close = opened.querySelector<HTMLButtonElement>("button[aria-label^='Close']")
            if (close !== null) close.click()
            else document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))
            await settle(500)
        }
    },
}
