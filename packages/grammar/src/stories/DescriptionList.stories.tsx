import type { Meta, StoryObj } from "@storybook/react-vite"
import * as G from "../common/index.js"
import { Matrix, State } from "./fixtures.js"
import { BookGlyph } from './fixtures.js';
import { UserGlyph } from './fixtures.js';

const meta: Meta = { title: "Compositions/Description list" }
export default meta
type Story = StoryObj

const ORDER_FACTS = [
    { id: "code", term: "Mã đơn hàng", description: "ORD-2026-0418" },
    { id: "customer", term: "Khách hàng", description: "Công ty TNHH Minh Châu" },
    { id: "owner", term: "Phụ trách", description: "Nguyễn Thu Hà" },
    { id: "total", term: "Tổng giá trị", description: "18.450.000 đ" },
] as const

/** DescriptionList states: divided rows, compact density, inside a SurfaceCard, and loading parity. */
export const States: Story = {
    render: () => (
        <Matrix>
            <State label="Divided rows in a Section" direction="column">
                <G.Section title="Thông tin đơn hàng">
                    <G.DescriptionList items={ORDER_FACTS} isDivided />
                </G.Section>
            </State>
            <State label="Compact density inside a SurfaceCard" direction="column">
                <G.SurfaceCard label="Hồ sơ thanh toán">
                    <G.DescriptionList items={ORDER_FACTS} isDivided density="compact" />
                </G.SurfaceCard>
            </State>
            <State label="Loading parity" direction="column">
                <G.Section title="Đang tải thông tin đơn hàng">
                    <G.DescriptionList items={ORDER_FACTS} isDivided isLoading />
                </G.Section>
            </State>
        </Matrix>
    ),
}

/** (5) A page head whose facts lead with who they name: the agent's and the owner's avatars, an account fact with its glyph. */
export const HeadFactsWithAvatars: Story = {
  render: () => (
    <G.Page
      header={{
        breadcrumbs: { label: 'Đường dẫn', items: [{ id: 'flows', label: 'Luồng', href: '#flows' }, { id: 'flow', label: 'Chăm khách mới' }] },
        title: 'Chăm khách mới',
        mark: <G.IconTile size="head" source={BookGlyph} activity="running" />,
        meta: (
          <G.DescriptionList
            items={[
              { id: 'agent', term: 'Agent', lead: { avatar: { name: 'Lan', kind: 'agent' } }, description: <G.Link href="#agent">Lan</G.Link> },
              { id: 'accounts', term: 'Tài khoản', lead: { icon: UserGlyph }, description: 'Zalo OA · Gmail' },
              { id: 'owner', term: 'Phụ trách', lead: { avatar: { name: 'Mai Hiền' } }, description: 'Mai Hiền +2' },
            ]}
          />
        ),
        status: <G.Text role="caption" tone="success">Đang bật</G.Text>,
      }}
    >
      <G.Text tone="muted">Nội dung trang.</G.Text>
    </G.Page>
  ),
};

HeadFactsWithAvatars.parameters = { ...{ layout: 'padded' }, ...HeadFactsWithAvatars.parameters };

/** A narrow list: each label over its value, a command after the last word; in a side pane the value stands at the line's end. */
export const NarrowValues: Story = {
  render: () => (
    <div style={{ maxWidth: '22rem' }}>
      <G.DescriptionList
        items={[
          { id: 'when', term: 'Runs when', description: <G.Cluster gap="inline" align="center"><G.Text>A new booking arrives, or 08:00 every day</G.Text><G.Link href="#diagram">Open the diagram</G.Link></G.Cluster> },
          { id: 'fails', term: 'When a run fails', description: 'The run stops at the failed step and the owner chooses to run again, take over or end it.' },
        ]}
      />
    </div>
  ),
};
