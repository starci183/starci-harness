import type { Meta, StoryObj } from "@storybook/react-vite"
import { useState } from "react"
import { expect, userEvent, waitFor, within } from "storybook/test"
import * as G from "../common/index.js"
import { Matrix, State } from "./fixtures.js"

const meta: Meta = { title: "Forms/ComboBox" }
export default meta
type Story = StoryObj

const BRANCHES: ReadonlyArray<G.ListOption> = [
    { id: "q1", label: "Chi nhánh Quận 1 — Nguyễn Huệ" },
    { id: "q3", label: "Chi nhánh Quận 3 — Võ Văn Tần" },
    { id: "td", label: "Chi nhánh Thủ Đức — Thảo Điền" },
    { id: "hn", label: "Chi nhánh Hoàn Kiếm — Tràng Tiền" },
]

const ControlledComboBox = () => {
    const [value, setValue] = useState<string | null>("q1")
    return (
        <G.ComboBox
            id="combobox-branch"
            label="Chi nhánh giao hàng"
            description="Nhập tên quận hoặc đường để lọc nhanh."
            placeholder="Chọn hoặc nhập chi nhánh..."
            options={BRANCHES}
            value={value}
            onValueChange={setValue}
            emptyState="Không tìm thấy chi nhánh phù hợp."
        />
    )
}

/** Default controlled ComboBox, free-entry custom value, pending fetch, disabled, and invalid states. */
export const States: Story = {
    render: () => (
        <Matrix maxWidth={480}>
            <State label="Controlled" direction="column">
                <ControlledComboBox />
            </State>
            <State label="Custom value (autocomplete)" direction="column">
                <G.ComboBox
                    id="combobox-custom"
                    label="Nguồn khách hàng"
                    placeholder="Chọn hoặc nhập nguồn mới..."
                    options={[
                        { id: "zalo", label: "Zalo OA" },
                        { id: "fb", label: "Facebook Page" },
                        { id: "web", label: "Website" },
                    ]}
                    allowsCustomValue
                />
            </State>
            <State label="Pending options" direction="column">
                <G.ComboBox
                    id="combobox-pending"
                    label="Khách hàng"
                    placeholder="Đang tìm kiếm..."
                    options={BRANCHES}
                    isPending
                />
            </State>
            <State label="Disabled and invalid" direction="column">
                <G.ComboBox
                    id="combobox-disabled"
                    label="Chi nhánh cố định"
                    options={BRANCHES}
                    defaultValue="q1"
                    isDisabled
                />
                <G.ComboBox
                    id="combobox-invalid"
                    label="Chi nhánh bắt buộc"
                    options={BRANCHES}
                    isInvalid
                    errorMessage="Vui lòng chọn một chi nhánh trước khi xác nhận đơn."
                />
            </State>
        </Matrix>
    ),
}

const PEOPLE: ReadonlyArray<G.SelectOption> = [
    { id: "lan", label: "Trần Thị Lan", description: "0900 000 001", avatar: {} },
    { id: "minh", label: "Lê Quang Minh", description: "0900 000 002", avatar: {} },
]

/** The server's part: it finds a person by phone, which the label does not hold. */
const PeopleSearch = () => {
    const [typed, setTyped] = useState("")
    const [value, setValue] = useState<string | null>("lan")
    const held = PEOPLE.find((person) => person.id === value)
    const found = typed === held?.label ? PEOPLE : PEOPLE.filter((person) => `${person.label} ${String(person.description)}`.includes(typed))
    return (
        <G.ComboBox
            id="combobox-people"
            label="Khách hàng"
            placeholder="Nhập tên hoặc số điện thoại"
            options={found}
            filter="none"
            menuTrigger="focus"
            emptyState="Không tìm thấy khách nào."
            value={value}
            onInputChange={setTyped}
            onValueChange={setValue}
        />
    )
}

/** People searched by the server: the avatar in the list and in the field, a match by phone, and the line of an empty list. */
export const PeopleFoundByTheServer: Story = {
    render: () => <Matrix maxWidth={480}><State label="Searched by phone" direction="column"><PeopleSearch /></State></Matrix>,
    play: async ({ canvasElement }) => {
        const input = within(canvasElement).getByRole("combobox")
        const page = within(canvasElement.ownerDocument.body)
        const group = input.closest(".starci-core-combo-box-group")
        await expect(group?.querySelector(".starci-core-avatar")).not.toBeNull()
        await userEvent.clear(input)
        await userEvent.type(input, "000 002")
        await expect(group?.querySelector(".starci-core-avatar")).toBeNull()
        const option = await page.findByRole("option", { name: "Lê Quang Minh" })
        await expect(option.querySelector(".starci-core-avatar")).not.toBeNull()
        await userEvent.clear(input)
        await userEvent.type(input, "zzz")
        await waitFor(async () => { await expect(page.getByText("Không tìm thấy khách nào.")).toBeVisible() })
    },
}

/** Skeleton loading state keeps the field's exact geometry while options resolve. */
export const Loading: Story = {
    render: () => (
        <Matrix maxWidth={480}>
            <State label="Loading" direction="column">
                <G.ComboBox
                    id="combobox-loading"
                    label="Chi nhánh giao hàng"
                    description="Nhập tên quận hoặc đường để lọc nhanh."
                    options={BRANCHES}
                    isLoading
                />
            </State>
        </Matrix>
    ),
}
