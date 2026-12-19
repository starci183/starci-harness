import type { Meta, StoryObj } from '@storybook/react-vite';
import type { SVGProps } from 'react';
import * as G from '../common/index.js';
import { BookGlyph, noop, UserGlyph } from './fixtures.js';

/**
 * THE RUNS TAB GAPS (0.64.28, reported by a workflow page's "Lượt chạy" tab). Six parts a page of runs needed and drew by hand:
 * 1. every round tile and round button centres its glyph exactly, at 20, 32, 40 and 48 (a play glyph sat top-left);
 * 2. a figure of a strip carries its own command (`Figure action`: the round pause or play at the end of the "Trạng thái" value);
 * 3. a state said in words takes the state's ink (`Text tone="success"`, `Figure tone`): "Đang bật" green, no dot, no badge;
 * 4. the dashed trailing add action (`TagGroup onAdd` + `addLabel`): "+ Thêm cách bắt đầu" after a door's ways, "+ Thêm trigger tự động" on a start;
 * 5. the labelled facts of a head (`DescriptionList` in `PageHeader`'s `meta` slot via `HeaderMetaContext`): a fact leads with the avatar of the person or agent it names;
 * 6. the 56 avatar (`Avatar size="lg"`) beside a "Tên và ảnh" setting.
 */
const meta: Meta = { title: 'Leaves/Runs tab gaps (0.64.28)', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

/** A play triangle drawn on its optical centre, as a run's resume command is. */
const PlayGlyph = (props: SVGProps<SVGSVGElement>) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" {...props}>
    <path d="M7 4.5v15l12.5-7.5z" />
  </svg>
);
const PauseGlyph = (props: SVGProps<SVGSVGElement>) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" {...props}>
    <path d="M8 5v14M16 5v14" />
  </svg>
);

/** (1) The glyph on the exact centre of every round tile (20 `item`, 40 `row`, 48 `head`, a subject tile running) and every round button (32, 40, 48). */
export const CentredGlyphs: Story = {
  render: () => (
    <G.Stack gap="section">
      <G.Cluster gap="section" align="center">
        <G.IconTile size="item" source={PlayGlyph} />
        <G.IconTile size="row" source={PlayGlyph} />
        <G.IconTile size="head" source={PlayGlyph} />
        <G.IconTile size="head" source={PlayGlyph} activity="running" />
        <G.IconTile size="row" step={7} />
        <G.IconTile state="done" />
      </G.Cluster>
      <G.Cluster gap="section" align="center">
        <G.IconButton label="Chạy lại" source={PlayGlyph} onPress={noop} />
        <G.IconButton size="md" label="Chạy lại" source={PlayGlyph} onPress={noop} />
        <G.IconButton size="lg" label="Chạy lại" source={PlayGlyph} onPress={noop} />
        <G.IconButton label="Tạm dừng" source={PauseGlyph} onPress={noop} />
        <G.Avatar size="sm" name="Mai Hiền" />
      </G.Cluster>
    </G.Stack>
  ),
};

/** (2) + (3) The state strip of a workflow: "Trạng thái" is "Đang bật" in the success ink with its round pause at the end of the value line. */
export const FigureActionAndTone: Story = {
  render: () => (
    <div style={{ maxInlineSize: 880 }}>
      <G.Section
        kind="figures"
        ariaLabel="Trạng thái luồng"
        items={[
          { id: 'running', term: 'Trạng thái', value: 'Đang bật', meta: 'Nhận sự kiện mới', action: { label: 'Tạm dừng', source: PauseGlyph, onPress: noop } },
          { id: 'live', term: 'Đang chạy', value: 3, meta: 'Chạy 2 · Chờ bạn 1' },
          { id: 'queued', term: 'Đang chờ', value: 0 },
          { id: 'oldest', term: 'Chờ lâu nhất', value: '—' },
        ]}
      />
    </div>
  ),
};

/** (2) The same strip paused: "Tắt" in the default ink, the round play to resume, and the pending press. */
export const FigureActionPaused: Story = {
  render: () => (
    <div style={{ maxInlineSize: 880 }}>
      <G.Section
        kind="figures"
        ariaLabel="Trạng thái luồng"
        items={[
          { id: 'running', term: 'Trạng thái', value: 'Tắt', meta: 'Không nhận sự kiện mới · 2 lượt đang giữ', action: { label: 'Chạy lại', source: PlayGlyph, onPress: noop } },
          { id: 'live', term: 'Đang chạy', value: 2 },
          { id: 'queued', term: 'Đang chờ', value: 1 },
        ]}
      />
      <div style={{ blockSize: 24 }} />
      <G.Section
        kind="figures"
        ariaLabel="Đang tạm dừng"
        items={[
          { id: 'running', term: 'Trạng thái', value: 'Đang bật', action: { label: 'Tạm dừng', source: PauseGlyph, onPress: noop, isPending: true } },
          { id: 'live', term: 'Đang chạy', value: 1 },
        ]}
      />
    </div>
  ),
};

/** (3) A state in words takes the state's ink in any role, a caption included: no dot, no badge. */
export const TextStatusTones: Story = {
  render: () => (
    <G.Stack gap="row">
      <G.Text tone="success">Đang bật</G.Text>
      <G.Text tone="warning">Chờ bạn duyệt</G.Text>
      <G.Text tone="danger">Lỗi ở bước Gửi email</G.Text>
      <G.Text role="caption" tone="success">Đang bật</G.Text>
    </G.Stack>
  ),
};

/** (4) The dashed trailing add control inside TagGroup (`onAdd` + `addLabel`), after items or alone; disabled and pending. */
export const TagGroupAdd: Story = {
  render: () => (
    <G.Stack gap="section">
      <G.TagGroup
        label="Cách bắt đầu"
        size="sm"
        items={[{ id: 'manual', label: 'Bấm chạy' }, { id: 'cron', label: 'Mỗi sáng 8:00' }]}
        onAdd={noop}
        addLabel="Thêm cách bắt đầu"
      />
      <G.Cluster gap="inline" align="center">
        <G.TagGroup label="Trigger tự động" items={[]} onAdd={noop} addLabel="Thêm trigger tự động" />
        <G.TagGroup label="Cách bắt đầu (khoá)" items={[]} onAdd={noop} addLabel="Thêm cách bắt đầu" isAddDisabled />
        <G.TagGroup label="Cách bắt đầu (đang tải)" items={[]} onAdd={noop} addLabel="Thêm cách bắt đầu" isAddPending />
      </G.Cluster>
    </G.Stack>
  ),
};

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

/** (6) The 56 avatar of the identity being edited, beside its 40 and 24 siblings for scale. */
export const AvatarLarge: Story = {
  render: () => (
    <G.Cluster gap="section" align="center">
      <G.Avatar size="lg" name="Lan" kind="agent" />
      <G.Avatar size="md" name="Lan" kind="agent" />
      <G.Avatar size="sm" name="Lan" kind="agent" />
      <G.Avatar size="lg" name="Mai Hiền" isLoading />
    </G.Cluster>
  ),
};
