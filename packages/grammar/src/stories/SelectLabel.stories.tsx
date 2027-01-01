import type { Meta, StoryObj } from "@storybook/react-vite"
import * as G from "../common/index.js"
import { Matrix, State, UploadGlyph } from "./fixtures.js"
import { HeroCalendar, HeroFunnel } from './heroicons.js';

/*
 * A row picker whose label is the row's own words (a level per connection): `isLabelHidden` keeps the label as the accessible name and
 * draws only the control, in the ready and in the loading state alike (same box).
 */

const meta: Meta = { title: "Forms/Select hidden label" }
export default meta
type Story = StoryObj

const options = [{ id: "all", label: "Everything" }, { id: "read", label: "Read only" }, { id: "none", label: "Nothing" }]

export const SelectHiddenLabel: Story = {
    render: () => (
        <Matrix maxWidth={320}>
            <State label="Visible label (the default)" direction="column"><G.Select label="Level" options={options} defaultValue="read" /></State>
            <State label="isLabelHidden: the label names the control and is not drawn" direction="column"><G.Select label="Level for Email" isLabelHidden options={options} defaultValue="read" /></State>
            <State label="isLabelHidden, loading (same box)" direction="column"><G.Select label="Level for Email" isLabelHidden options={options} defaultValue="read" isLoading /></State>
        </Matrix>
    ),
}

const FileCard = ({ isLoading }: { readonly isLoading?: boolean }) => (
    <G.SurfaceCard label="Profile picture" {...(isLoading === undefined ? {} : { isLoading })}>
        <G.FileDropzone label="Picture" prompt="Drop a picture or choose one" description="PNG, JPEG or WebP." accept="image/*" />
        <G.FileButton label="Change picture" source={UploadGlyph} onFilesChange={() => undefined} />
    </G.SurfaceCard>
)

export const FileControlsLoading: Story = {
    render: () => (
        <Matrix maxWidth={420}>
            <State label="Ready" direction="column"><FileCard /></State>
            <State label="Loading (the card's flag reaches both controls: same boxes, labels real)" direction="column"><FileCard isLoading /></State>
            <State label="Own flag" direction="column">
                <G.FileDropzone label="Picture" prompt="Drop a picture or choose one" isLoading />
                <G.FileButton label="Change picture" source={UploadGlyph} onFilesChange={() => undefined} isLoading />
            </State>
        </Matrix>
    ),
}

const VIEWPORTS = {
  phone360: { name: 'Phone 360 x 740', styles: { width: '360px', height: '740px' }, type: 'mobile' },
  phone375: { name: 'Phone 375 x 812', styles: { width: '375px', height: '812px' }, type: 'mobile' },
  phone390: { name: 'Phone 390 x 844', styles: { width: '390px', height: '844px' }, type: 'mobile' },
} as const;

const at = (value: keyof typeof VIEWPORTS) => ({
  parameters: { viewport: { options: VIEWPORTS }, grammar: { bleed: true } },
  globals: { viewport: { value, isRotated: false } },
});

/* ---------------------------------------------------------------- 1. Select is 40 */

const PLAN_OPTIONS: ReadonlyArray<G.ListOption> = [
  { id: 'starter', label: 'Khởi đầu' },
  { id: 'team', label: 'Nhóm' },
  { id: 'business', label: 'Doanh nghiệp có nhiều chi nhánh trên toàn quốc' },
];

/** The three appearances of Select beside an Input: every box is 44 on the phone (the vendor's 16px value does not grow the trigger). */
const SelectHeights = () => (
  <div style={{ padding: 16 }}>
    <G.Stack gap="row">
      <G.Input id="m2-name" name="name" label="Tên khách" defaultValue="Chị Phương Hà" />
      <G.Select label="Kênh quen dùng" placeholder="Chưa chọn" options={PLAN_OPTIONS} />
      <G.Select label="Gói" options={PLAN_OPTIONS} defaultValue="business" />
      <G.Select label="Gói" appearance="pill" prefix="Gói:" options={PLAN_OPTIONS} defaultValue="team" />
      <G.Select label="Gói" isLabelHidden appearance="compact" options={PLAN_OPTIONS} defaultValue="starter" />
    </G.Stack>
  </div>
);

export const Select375: Story = { name: 'Select: the trigger is one control height (375)', ...at('phone375'), render: () => <SelectHeights /> };

export const Select390: Story = { name: 'Select: the trigger is one control height (390)', ...at('phone390'), render: () => <SelectHeights /> };

/** A Select with a glyph at the start of its trigger, in the field, pill and compact appearances; with a prefix the glyph stands before it. */
export const SelectWithIcon: Story = {
  render: () => (
    <Matrix maxWidth={360}>
      <State label="field" direction="column"><G.Select label="Period" icon={HeroCalendar} options={[{ id: "week", label: "This week" }, { id: "month", label: "This month" }]} defaultValue="week" /></State>
      <State label="pill with a prefix" direction="column"><G.Select label="Status" appearance="pill" icon={HeroFunnel} prefix="Status:" options={[{ id: "open", label: "Open" }, { id: "done", label: "Done" }]} defaultValue="open" /></State>
      <State label="compact" direction="column"><G.Select label="Period" appearance="compact" icon={HeroCalendar} options={[{ id: "week", label: "This week" }, { id: "month", label: "This month" }]} defaultValue="month" /></State>
      <State label="loading (same box)" direction="column"><G.Select label="Period" appearance="compact" icon={HeroCalendar} options={[{ id: "week", label: "This week" }]} defaultValue="week" isLoading /></State>
    </Matrix>
  ),
}

SelectWithIcon.parameters = { ...{ layout: "padded" }, ...SelectWithIcon.parameters };

const countries = [{ id: "vn", label: "Vietnam" }, { id: "jp", label: "Japan" }]

/** Read only: the value looks as an `Input`'s does, takes the focus, is read out as read only, goes with its form, and nothing opens. */
export const SelectReadOnly: Story = {
  render: () => (
    <Matrix maxWidth={360}>
      <State label="beside an Input" direction="column">
        <G.Input id="readonly-name" name="readonlyName" label="Company" defaultValue="Cedar Thread" description="Set by the owner." isReadOnly />
        <G.Select label="Country" name="country" options={countries} defaultValue="vn" description="Set by the owner." isReadOnly />
      </State>
      <State label="required, with a mark, in a pill, nothing chosen" direction="column">
        <G.Select label="Country" options={countries} value="jp" isRequired isReadOnly />
        <G.Select label="Assistant" options={[{ id: "claude", label: "Claude", logo: "claude" }]} value="claude" isReadOnly />
        <G.Select label="Period" appearance="pill" icon={HeroCalendar} prefix="Period:" options={[{ id: "week", label: "This week" }]} value="week" isReadOnly />
        <G.Select label="Country" options={countries} placeholder="Not chosen" isReadOnly />
      </State>
      <State label="for comparison: open to change, disabled" direction="column">
        <G.Select label="Country" options={countries} defaultValue="vn" />
        <G.Select label="Country" options={countries} defaultValue="vn" isDisabled />
      </State>
    </Matrix>
  ),
}
