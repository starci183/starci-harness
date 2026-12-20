import type { Meta, StoryObj } from "@storybook/react-vite"
import "../core/ext/demo/styles.css"
import { DemoStage, DemoStageCarry, DemoStageTiles, type DemoStageTile, type DemoStageTilesOutcome } from "../core/ext/demo/index.js"
import * as G from "../common/index.js"
import { Matrix, State } from "./fixtures.js"

/**
 * REEL CHOREOGRAPHY (0.64.112, A21): `DemoStageTiles`, a frame-driven field of tool tiles that enter, bob, tangle and then fuse into the centre
 * or scatter outward; and `DemoStageCarry`, a Board card ghost carried across the stage by the pointer while the Board hides the card it lifted.
 * Each story draws every phase side by side (the `frame` / `progress` args move the first stage), so every state is rendered for the DNA check.
 */
const meta: Meta = { title: "Extensions/DemoStage reel" }
export default meta

const STAGE = { width: 720, height: 420 } as const

const logo = (fill: string): string =>
    `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 36 36"><rect width="36" height="36" rx="8" fill="${fill}"/></svg>`)}`

const TILES: ReadonlyArray<DemoStageTile> = [
    { id: "zalo", x: 24, y: 30, turn: -3, image: { src: logo("#0068ff"), alt: "Zalo" }, name: "Zalo OA", note: "Khách nhắn, không ai trả lời" },
    { id: "sheet", x: 380, y: 52, turn: 2, image: { src: logo("#0f9d58"), alt: "Sheets" }, name: "Google Sheets", note: "Lead nằm trong file của ai đó" },
    { id: "bank", x: 40, y: 168, turn: 2.5, image: { src: logo("#e11d48"), alt: "Bank" }, name: "Internet Banking", note: "Tiền về, không ai đối soát" },
    { id: "mail", x: 400, y: 190, turn: -2, image: { src: logo("#f59e0b"), alt: "Mail" }, name: "Email", note: "Báo giá gửi rồi quên" },
    { id: "ads", x: 80, y: 306, turn: -1.5, image: { src: logo("#7c3aed"), alt: "Ads" }, name: "Facebook Ads", note: "Chi tiền, không biết ra đơn" },
    { id: "crm", x: 420, y: 320, turn: 3, image: { src: logo("#0891b2"), alt: "CRM" }, name: "CRM cũ", note: "Không ai mở từ tháng trước" },
]

const TANGLE: ReadonlyArray<string> = [
    "M140 60 C 300 140, 240 220, 470 80",
    "M120 200 C 260 160, 360 300, 520 220",
    "M180 330 C 300 260, 400 400, 520 340",
    "M470 80 C 560 160, 380 190, 520 220",
    "M120 200 C 80 260, 240 300, 180 330",
]

type TilesArgs = { readonly frame: number; readonly outcome: DemoStageTilesOutcome }

const Field = ({ frame, outcome, resolveAt }: { readonly frame: number; readonly outcome: DemoStageTilesOutcome; readonly resolveAt?: number }) => (
    <DemoStage width={STAGE.width} height={STAGE.height} label="Six tools, each with its own login">
        <DemoStageTiles
            label="Six tools tangled together"
            tiles={TILES}
            frame={frame}
            stageWidth={STAGE.width}
            stageHeight={STAGE.height}
            tangle={TANGLE}
            outcome={outcome}
            {...(resolveAt === undefined ? {} : { resolveAt })}
        />
    </DemoStage>
)

/** The field at its `frame`, then each phase: entering (frame 8), tangled and bobbing (60), mid-resolution (100) and resolved (130), with `resolveAt` 90. */
export const TilesFuseAndScatter: StoryObj<TilesArgs> = {
    args: { frame: 60, outcome: "fuse" },
    argTypes: { frame: { control: { type: "range", min: 0, max: 140, step: 1 } }, outcome: { control: "inline-radio", options: ["fuse", "scatter"] } },
    render: (args) => (
        <Matrix maxWidth={760}>
            <State label={`Frame ${String(args.frame)}, ${args.outcome}`} direction="column">
                <Field frame={args.frame} outcome={args.outcome} resolveAt={90} />
            </State>
            <State label="Entering one after another (frame 8)" direction="column">
                <Field frame={8} outcome="fuse" resolveAt={90} />
            </State>
            <State label="Holding, no resolution given (frame 60)" direction="column">
                <Field frame={60} outcome="fuse" />
            </State>
            <State label="Fusing into the centre with the accent flash (frame 108)" direction="column">
                <Field frame={108} outcome="fuse" resolveAt={90} />
            </State>
            <State label="Scattering outward (frame 100)" direction="column">
                <Field frame={100} outcome="scatter" resolveAt={90} />
            </State>
            <State label="Scattered, gone (frame 130)" direction="column">
                <Field frame={130} outcome="scatter" resolveAt={90} />
            </State>
        </Matrix>
    ),
}

const CARRIED_ROW: G.ListRowData = {
    id: "ada",
    title: "Chị Lan, Spa Hoa Mai",
    description: "Hỏi giá gói chăm sóc da 6 buổi",
    badges: [{ label: "Mới", tone: "accent" }],
}

const COLUMNS: ReadonlyArray<G.BoardColumn> = [
    { id: "new", title: "Khách mới", count: 2, items: [CARRIED_ROW, { id: "bo", title: "Anh Minh", description: "Hẹn gọi lại thứ năm" }], empty: <G.EmptyNotice message="Chưa có khách" /> },
    { id: "talking", title: "Đang tư vấn", count: 0, items: [], empty: <G.EmptyNotice message="Chưa có ai" /> },
]

const FROM = { x: 28, y: 92, width: 300, height: 92 } as const
const TO = { x: 372, y: 92, width: 300, height: 92 } as const

type CarryArgs = { readonly progress: number; readonly lift: number }

const Carry = ({ progress, lift }: CarryArgs) => (
    <DemoStage width={STAGE.width} height={340} label="Moving a lead to the next stage">
        <G.Inset>
            <G.Board label="Pipeline" columns={COLUMNS} {...(lift > 0 ? { carriedId: CARRIED_ROW.id } : {})} />
        </G.Inset>
        <DemoStageCarry card={<G.BoardCardGhost row={CARRIED_ROW} />} from={FROM} to={TO} progress={progress} lift={lift} />
    </DemoStage>
)

/** The card at the args' travel and lift, then lifted at its column (0, 1), half way (0.5, 1), landing (1, 0.4) and put down (lift 0: nothing drawn). */
export const CarriedCard: StoryObj<CarryArgs> = {
    args: { progress: 0.5, lift: 1 },
    argTypes: { progress: { control: { type: "range", min: 0, max: 1, step: 0.05 } }, lift: { control: { type: "range", min: 0, max: 1, step: 0.05 } } },
    render: (args) => (
        <Matrix maxWidth={760}>
            <State label={`Travel ${String(args.progress)}, lift ${String(args.lift)}`} direction="column">
                <Carry progress={args.progress} lift={args.lift} />
            </State>
            <State label="Lifted off its column" direction="column">
                <Carry progress={0} lift={1} />
            </State>
            <State label="Landing in the next column" direction="column">
                <Carry progress={1} lift={0.4} />
            </State>
            <State label="Put down: the Board draws the card again" direction="column">
                <Carry progress={1} lift={0} />
            </State>
        </Matrix>
    ),
}

/** A bento grid's moving parts: a CheckList of more than three rows slides through them, Meters rise to their reading; three rows stay still. */
export const BentoMovingParts: StoryObj = {
    render: () => (
        <Matrix maxWidth={960}>
            <G.BentoGrid label="What NIVO keeps track of">
                <G.BentoCell span={3} isFeatured>
                    <G.SurfaceCard label="Việc đang chạy">
                        <G.CheckList
                            label="Việc đang chạy"
                            items={[
                                { id: "a", label: "Gửi báo giá cho chị Lan" },
                                { id: "b", label: "Nhắc anh Minh lịch hẹn thứ năm" },
                                { id: "c", label: "Đối soát 12 khoản tiền về hôm qua" },
                                { id: "d", label: "Chốt lịch chăm sóc da tuần sau" },
                                { id: "e", label: "Hỏi lại khách chưa trả lời Zalo" },
                            ]}
                        />
                    </G.SurfaceCard>
                </G.BentoCell>
                <G.BentoCell span={3}>
                    <G.SurfaceCard label="Doanh thu theo tuần">
                        <G.Stack gap="inline">
                            <G.Meter label="Tuần 1" value={35} />
                            <G.Meter label="Tuần 2" value={58} />
                            <G.Meter label="Tuần 3" value={80} />
                        </G.Stack>
                    </G.SurfaceCard>
                </G.BentoCell>
                <G.BentoCell span={2}>
                    <G.SurfaceCard label="Ba việc, đứng yên">
                        <G.CheckList
                            label="Ba việc"
                            items={[
                                { id: "a", label: "Một" },
                                { id: "b", label: "Hai" },
                                { id: "c", label: "Ba" },
                            ]}
                        />
                    </G.SurfaceCard>
                </G.BentoCell>
            </G.BentoGrid>
        </Matrix>
    ),
}
