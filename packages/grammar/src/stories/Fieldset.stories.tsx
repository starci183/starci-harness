import type { Meta, StoryObj } from "@storybook/react-vite"
import * as G from "../common/index.js"
import { Matrix, State } from "./fixtures.js"

const meta: Meta = { title: "Forms/Fieldset" }
export default meta
type Story = StoryObj

/** Fieldset grouping related fields with legend, description, actions, error message, and disabled state. */
export const States: Story = {
    render: () => (
        <Matrix>
            <State label="The three sizes of a form: title, group label, field label" direction="column">
                <G.Form onSubmit={() => undefined}>
                    <G.Heading level={2}>Hóa đơn</G.Heading>
                    <G.Fieldset legend="Bên mua">
                        <G.Input id="fs-buyer" name="buyer" label="Tên người mua" defaultValue="Lan Nguyễn" />
                    </G.Fieldset>
                    <G.Fieldset legend="Nơi nhận">
                        <G.Input id="fs-mail" name="mail" label="Email nhận hóa đơn" defaultValue="lan@example.com" />
                    </G.Fieldset>
                </G.Form>
            </State>
            <State label="Default fieldset with description" direction="column">
                <G.Fieldset
                    legend="Thông tin xuất hóa đơn"
                    description="Thông tin này in trực tiếp trên hóa đơn điện tử gửi cho khách hàng."
                >
                    <G.Grid kind="form">
                        <G.Input id="fs-company" name="company" label="Tên doanh nghiệp" defaultValue="Công ty TNHH Mộc An" />
                        <G.Input id="fs-tax" name="taxId" label="Mã số thuế" defaultValue="0318492011" />
                    </G.Grid>
                </G.Fieldset>
            </State>
            <State label="Disabled fieldset with error message" direction="column">
                <G.Fieldset
                    legend="Cấu hình khóa sổ"
                    errorMessage="Chỉ chủ tài khoản mới có quyền thay đổi ngày khóa sổ."
                    isDisabled
                >
                    <G.Input id="fs-lock-day" name="lockDay" label="Ngày khóa sổ hằng tháng" defaultValue="Ngày 05" />
                </G.Fieldset>
            </State>
        </Matrix>
    ),
}
