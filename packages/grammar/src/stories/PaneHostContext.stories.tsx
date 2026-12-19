import { useState } from "react"
import type { Meta, StoryObj } from "@storybook/react-vite"
import * as G from "../common/index.js"
import { Matrix, State } from "./fixtures.js"

const meta: Meta = { title: "Frames/PaneHostContext" }
export default meta
type Story = StoryObj

/** PaneSection, Tabs and PrimaryRailLayout read PaneHostContext / PaneHeadRowContext and self-stamp their host states (Law 7). */
export const HostContextStamps: Story = {
    render: () => {
        const [tab, setTab] = useState("all")
        return (
            <Matrix maxWidth={1040}>
                <State label="Section filter hosting Tabs (data-grammar-tabs-host=section-filter)" direction="column">
                    <G.Section
                        title="Đề xuất chờ duyệt"
                        filter={
                            <G.Tabs
                                label="Lọc trạng thái đề xuất"
                                kind="filter"
                                selectedKey={tab}
                                onSelect={setTab}
                                items={[
                                    { id: "all", label: "Tất cả", count: 14 },
                                    { id: "pending", label: "Chờ duyệt", count: 5 },
                                    { id: "done", label: "Đã duyệt", count: 9 },
                                ]}
                            />
                        }
                    >
                        <G.Text tone="muted">Tabs tự đọc PaneHostContext và tự vẽ đường kẻ đáy trong phần CSS của chính nó.</G.Text>
                    </G.Section>
                </State>
                <State label="PrimaryRailLayout hosting a named aside rail (railLabel)" direction="column">
                    <G.PrimaryRailLayout
                        isDivided
                        railLabel="Tóm tắt ca trực"
                        primary={
                            <G.SurfaceCard>
                                <G.Heading level={3}>Nội dung chính</G.Heading>
                                <G.Text tone="muted">Cột chính cạnh cột phụ có đường ngăn chia của PrimaryRailLayout.</G.Text>
                            </G.SurfaceCard>
                        }
                        rail={
                            <G.SurfaceCard>
                                <G.Text tone="muted">Cột phụ bên trong PrimaryRailLayout với vai trò landmark aside.</G.Text>
                            </G.SurfaceCard>
                        }
                    />
                </State>
                <State label="PaneGrid head slot, footer and shared head-row context" direction="column">
                    <div style={{ height: 320 }}>
                        <G.PaneGrid label="Không gian vận hành" areas={["list detail"]}>
                            <G.Pane area="list" head={{ title: "Danh sách phiếu" }}>
                                <G.PaneSection>
                                    <G.Text tone="muted">Phiếu nhập kho tháng 12.</G.Text>
                                </G.PaneSection>
                            </G.Pane>
                            <G.Pane
                                area="detail"
                                head={{ title: "Chi tiết duyệt chi" }}
                                footer={
                                    <G.PaneSection as="footer" rule="start">
                                        <G.Text role="caption" tone="muted">Footer tự bỏ viền trùng qua PaneHostContext.</G.Text>
                                    </G.PaneSection>
                                }
                            >
                                <G.PaneSection>
                                    <G.Text tone="muted">Nội dung chi tiết của phiếu đang mở.</G.Text>
                                </G.PaneSection>
                            </G.Pane>
                        </G.PaneGrid>
                    </div>
                </State>
            </Matrix>
        )
    },
    play: async ({ canvasElement }) => {
        const tabs = canvasElement.querySelector<HTMLElement>('[data-component="Tabs"]')
        if (tabs?.getAttribute("data-grammar-tabs-host") !== "section-filter") {
            throw new Error(`Expected Tabs data-grammar-tabs-host="section-filter", got ${String(tabs?.getAttribute("data-grammar-tabs-host"))}`)
        }
        const railAside = canvasElement.querySelector<HTMLElement>('aside[data-grammar-rail-region="true"]')
        if (railAside?.getAttribute("aria-label") !== "Tóm tắt ca trực") {
            throw new Error("Expected PrimaryRailLayout with railLabel to render an aside[data-grammar-rail-region]")
        }
        const footerSection = canvasElement.querySelector<HTMLElement>('[data-component="PaneSection"][data-grammar-pane-host="pane-footer"]')
        if (footerSection === null) {
            throw new Error("Expected footer PaneSection to stamp data-grammar-pane-host=pane-footer")
        }
        const headSection = canvasElement.querySelector<HTMLElement>('[data-component="PaneSection"][data-grammar-pane-host="pane-head-slot"]')
        if (headSection === null) {
            throw new Error("Expected head PaneSection to stamp data-grammar-pane-host=pane-head-slot")
        }
    },
}
