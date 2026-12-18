import { useState } from "react"
import type { Meta, StoryObj } from "@storybook/react-vite"
import * as G from "../common/index.js"
import { Matrix, State, noop } from "./fixtures.js"

const meta: Meta = { title: "Composites/Wizard" }
export default meta
type Story = StoryObj

const ASSESSMENT_LABELS: G.WizardLabels = {
    progress: "Tiến độ đánh giá vận hành",
    back: "Quay lại",
    next: "Tiếp theo",
    finish: "Xem kết quả",
    restart: "Làm lại đánh giá",
    stepOf: "Bước {current} / {total}",
}

const AssessmentWizardDemo = () => {
    const [teamSize, setTeamSize] = useState<string | null>(null)
    const [channel, setChannel] = useState<string | null>(null)
    const [approval, setApproval] = useState<string | null>(null)

    const steps: readonly G.WizardStep[] = [
        {
            id: "team",
            label: "Quy mô đội ngũ",
            title: "Đội vận hành của bạn hiện có bao nhiêu người?",
            description: "Chọn mức gần nhất với số nhân sự xử lý đơn và phê duyệt mỗi ngày.",
            isNextDisabled: teamSize === null,
            nextDisabledReason: "Chọn một quy mô đội ngũ để tiếp tục.",
            content: (
                <G.RadioGroup
                    label="Quy mô đội ngũ"
                    isLabelHidden
                    appearance="rows"
                    value={teamSize}
                    onValueChange={setTeamSize}
                    options={[
                        { value: "small", label: "Dưới 10 người (1 chi nhánh hoặc cửa hàng)" },
                        { value: "medium", label: "Từ 10 đến 50 người (nhiều ca hoặc nhiều chi nhánh)" },
                        { value: "large", label: "Trên 50 người (có bộ phận kế toán và vận hành riêng)" },
                    ]}
                />
            ),
        },
        {
            id: "channel",
            label: "Kênh nhận yêu cầu",
            title: "Yêu cầu khách hàng và nội bộ hiện đi qua kênh nào nhiều nhất?",
            description: "Nguồn tin chính quyết định cách hệ thống gom việc về một hàng đợi.",
            isNextDisabled: channel === null,
            nextDisabledReason: "Chọn một kênh chính để tiếp tục.",
            content: (
                <G.RadioGroup
                    label="Kênh nhận yêu cầu"
                    isLabelHidden
                    appearance="rows"
                    value={channel}
                    onValueChange={setChannel}
                    options={[
                        { value: "chat", label: "Nhóm chat nội bộ và tin nhắn Zalo" },
                        { value: "sheet", label: "Bảng tính và biểu mẫu gửi tay" },
                        { value: "mixed", label: "Cả nhóm chat, điện thoại và nhiều phần mềm rời" },
                    ]}
                />
            ),
        },
        {
            id: "approval",
            label: "Hạn mức duyệt",
            title: "Bước duyệt chi và đổi lịch hiện được chốt như thế nào?",
            description: "Giúp xác định mức tự động hoá phù hợp mà vẫn giữ quyền kiểm soát.",
            isNextDisabled: approval === null,
            nextDisabledReason: "Chọn một cách duyệt để xem kết quả.",
            content: (
                <G.RadioGroup
                    label="Hạn mức duyệt"
                    isLabelHidden
                    appearance="rows"
                    value={approval}
                    onValueChange={setApproval}
                    options={[
                        { value: "owner", label: "Chủ doanh nghiệp duyệt trực tiếp mọi khoản" },
                        { value: "manager", label: "Quản lý chi nhánh duyệt theo hạn mức, khoản lớn gửi chủ" },
                    ]}
                />
            ),
        },
    ]

    return (
        <G.Wizard
            label="Đánh giá mức độ sẵn sàng vận hành"
            steps={steps}
            labels={ASSESSMENT_LABELS}
            onRestart={() => {
                setTeamSize(null)
                setChannel(null)
                setApproval(null)
            }}
            result={
                <G.Stack gap="row">
                    <G.Cluster gap="inline">
                        <G.Badge tone="success">Mức 2: Sẵn sàng chuẩn hoá</G.Badge>
                        <G.Badge tone="neutral">3 tiêu chí đã đánh giá</G.Badge>
                    </G.Cluster>
                    <G.Heading level={3}>Nên bắt đầu từ hàng đợi duyệt chi và phân công ca</G.Heading>
                    <G.Text tone="muted">
                        Dữ liệu cho thấy nhóm đang mất nhiều thời gian ghép tin nhắn thủ công. Chuẩn hoá một luồng duyệt tập trung sẽ giảm sai sót ngay trong tuần đầu tiên.
                    </G.Text>
                </G.Stack>
            }
        />
    )
}

/** Sequential 3-step assessment wizard with validation gating, Back/Next/Finish transitions, result panel and restart. */
export const AssessmentFlow: Story = {
    render: () => (
        <Matrix maxWidth={760}>
            <State label="Sequential assessment with validation gate and result panel" direction="column">
                <AssessmentWizardDemo />
            </State>
        </Matrix>
    ),
    play: async ({ canvasElement }) => {
        const wizard = canvasElement.querySelector<HTMLElement>('[data-component="Wizard"]')
        if (wizard === null) throw new Error("Wizard must render in AssessmentFlow")
        if (wizard.getAttribute("data-grammar-wizard-state") !== "active") {
            throw new Error("Wizard must start in active state")
        }
        if (wizard.getAttribute("data-grammar-wizard-step") !== "team") {
            throw new Error("Wizard must start on first step")
        }
        const actions = wizard.querySelector<HTMLElement>('[data-grammar-wizard-actions="true"]')
        if (actions === null) throw new Error("Wizard actions bar must render")
        const nextBtn = actions.querySelector<HTMLButtonElement>("button")
        if (nextBtn === null || !nextBtn.disabled) {
            throw new Error("Next button must be disabled before an option is selected")
        }
    },
}

/** Multi-step deployment flow where the user can jump directly between named steps via Stepper markers. */
export const JumpableDeploymentSteps: Story = {
    render: () => {
        const steps: readonly G.WizardStep[] = [
            {
                id: "customer",
                label: "Khách hàng",
                title: "Thông tin doanh nghiệp triển khai",
                description: "Xác nhận tên đơn vị và người phụ trách bàn giao.",
                content: (
                    <G.Stack gap="row">
                        <G.Input id="wizard-company" name="company" label="Tên doanh nghiệp" value="Chuỗi Bếp Nhà Sài Gòn" onValueChange={noop} />
                        <G.Input id="wizard-email" name="email" label="Email quản trị" value="vanhanh@bepnha.vn" onValueChange={noop} />
                    </G.Stack>
                ),
            },
            {
                id: "target",
                label: "Máy chủ",
                title: "Chọn vùng triển khai",
                description: "Dữ liệu được đặt tại cụm máy chủ gần người dùng nhất.",
                state: "error",
                content: (
                    <G.Alert
                        tone="cautionary"
                        title="Cần xác nhận lại chứng chỉ tên miền"
                        description="Bản ghi DNS chưa trỏ về cụm Singapore. Kiểm tra lại cấu hình trước khi khởi chạy."
                    />
                ),
            },
            {
                id: "review",
                label: "Khởi chạy",
                title: "Kiểm tra cấu hình trước khi phát hành",
                description: "Mọi thiết lập có thể điều chỉnh lại sau khi bàn giao.",
                content: (
                    <G.Text tone="muted">
                        Cụm triển khai đã sẵn sàng với 3 phân hệ: Quy trình duyệt, Hộp thư hợp nhất và Báo cáo ngày.
                    </G.Text>
                ),
            },
        ]

        return (
            <Matrix maxWidth={840}>
                <State label="Jumpable steps (allowStepSelect renders Stepper markers)" direction="column">
                    <G.Wizard
                        label="Triển khai hệ thống mới"
                        steps={steps}
                        allowStepSelect
                        labels={{
                            progress: "Các bước triển khai",
                            back: "Bước trước",
                            next: "Tiếp tục",
                            finish: "Khởi chạy ngay",
                        }}
                        onComplete={noop}
                    />
                </State>
            </Matrix>
        )
    },
}

/** Loading and submitting states keep the wizard anatomy intact with inert/pending controls. */
export const LoadingAndSubmitting: Story = {
    render: () => {
        const steps: readonly G.WizardStep[] = [
            {
                id: "confirm",
                label: "Xác nhận",
                title: "Xác nhận phát hành gói dịch vụ",
                description: "Hệ thống đang khởi tạo không gian làm việc cho chi nhánh mới.",
                content: (
                    <G.Text tone="muted">
                        Không đóng trang này trong khi quá trình khởi tạo đang hoàn tất.
                    </G.Text>
                ),
            },
        ]

        return (
            <Matrix maxWidth={760}>
                <State label="Submitting final step (Finish is pending, Back disabled)" direction="column">
                    <G.Wizard
                        label="Xác nhận phát hành"
                        steps={steps}
                        isSubmitting
                        labels={{
                            progress: "Tiến độ phát hành",
                            back: "Quay lại",
                            next: "Tiếp theo",
                            finish: "Đang khởi tạo",
                        }}
                    />
                </State>
                <State label="Loading flow data (aria-busy)" direction="column">
                    <G.Wizard
                        label="Đang tải cấu hình"
                        steps={steps}
                        isLoading
                        labels={{
                            progress: "Tiến độ cấu hình",
                            back: "Quay lại",
                            next: "Tiếp theo",
                            finish: "Hoàn tất",
                        }}
                    />
                </State>
            </Matrix>
        )
    },
}

/** Foreign theme: HeroUI tokens alone repaint the wizard surface, stepper progress and buttons. */
export const ForeignTheme: Story = {
    render: () => (
        <G.BrandTheme accent="#1d4ed8" scope="subtree">
            <Matrix maxWidth={760}>
                <State label="Unrelated cobalt brand accent via BrandTheme" direction="column">
                    <AssessmentWizardDemo />
                </State>
            </Matrix>
        </G.BrandTheme>
    ),
}
