import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';
import { TablerLink } from '../core/leaf/Icon/tabler.js';
import { RIBBON, TREE, glyph } from './vaultFixtures.js';

/**
 * VaultFrame: full notes-vault shell combining Ribbon, collapsible/resizable left FileTree,
 * center NoteTabs + note body, right SidePanel, and bottom StatusBar; collapses to sheets on phone widths.
 */
const meta: Meta = {
  title: 'Vault/VaultFrame',
  parameters: { layout: 'padded' },
};
export default meta;

type Story = StoryObj;

export const DefaultDesktop: Story = {
  render: () => (
    <div style={{ height: '32rem', border: '1px solid var(--separator)', borderRadius: 'var(--grammar-radius-surface)', overflow: 'hidden' }}>
      <G.VaultFrame
        label="Kho kiến thức"
        leftLabel="Tệp"
        rightLabel="Bảng bên"
        closeLabel="Đóng"
        ribbon={<G.Ribbon label="Thanh công cụ" items={RIBBON} activeId="files" onSelect={() => undefined} />}
        left={<G.FileTree label="Tệp" nodes={TREE} defaultExpandedIds={['f-services']} selectedId="n-price" />}
        centerHead={<G.NoteTabs tabs={[{ id: 'n-price', title: 'Bảng giá dịch vụ' }]} activeId="n-price" onSelect={() => undefined} onClose={() => undefined} />}
        center={
          <div style={{ padding: '1.5rem' }}>
            <G.Stack gap="row">
              <G.Heading level={2}>Bảng giá dịch vụ</G.Heading>
              <G.Text>Cập nhật bảng giá chăm sóc da và liệu trình định kỳ cho toàn bộ chi nhánh.</G.Text>
            </G.Stack>
          </div>
        }
        right={
          <G.SidePanel
            activeId="backlinks"
            onSelect={() => undefined}
            tabs={[
              { id: 'backlinks', icon: glyph(TablerLink), label: 'Liên kết đến', count: 2, content: <G.Text>Chính sách khách hàng thân thiết, Quy trình lễ tân.</G.Text> },
            ]}
          />
        }
        status={<G.StatusBar start={[{ id: 'links', content: '2 liên kết đến' }]} end={[{ id: 'words', content: '128 từ' }, { id: 'saved', content: 'Đã lưu', tone: 'success' }]} />}
      />
    </div>
  ),
};

export const NarrowContainer: Story = {
  render: () => (
    <div style={{ height: '30rem', width: '24rem', border: '1px solid var(--separator)', borderRadius: 'var(--grammar-radius-surface)', overflow: 'hidden' }}>
      <G.VaultFrame
        label="Kho kiến thức trên điện thoại"
        leftLabel="Tệp"
        rightLabel="Bảng bên"
        closeLabel="Đóng"
        ribbon={<G.Ribbon label="Thanh công cụ" items={RIBBON} activeId="files" onSelect={() => undefined} />}
        left={<G.FileTree label="Tệp" nodes={TREE} defaultExpandedIds={['f-services']} selectedId="n-price" />}
        centerHead={<G.NoteTabs tabs={[{ id: 'n-price', title: 'Bảng giá dịch vụ' }]} activeId="n-price" onSelect={() => undefined} onClose={() => undefined} />}
        center={
          <div style={{ padding: '1rem' }}>
            <G.Text>Chế độ màn hình hẹp tự động thu gọn hai bảng bên thành ngăn kéo trượt.</G.Text>
          </div>
        }
        right={
          <G.SidePanel
            activeId="backlinks"
            onSelect={() => undefined}
            tabs={[
              { id: 'backlinks', icon: glyph(TablerLink), label: 'Liên kết đến', content: <G.Text>Không có liên kết.</G.Text> },
            ]}
          />
        }
        status={<G.StatusBar end={[{ id: 'saved', content: 'Đã lưu', tone: 'success' }]} />}
      />
    </div>
  ),
};
