import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import * as G from '../common/index.js';
import { HeroDocumentDuplicate, HeroEye, HeroFolder, HeroPencil, HeroTrash } from '../core/leaf/Icon/heroicons.js';
import { noop } from './fixtures.js';

/**
 * DropdownMenu: command and destination menu with sections, shortcuts, badges, switch toggles,
 * single-selection checks, submenus, disabled items, and danger actions.
 */
const meta: Meta = {
  title: 'Overlays/DropdownMenu',
  parameters: { layout: 'padded' },
};
export default meta;

type Story = StoryObj;

export const SectionsSwitchesAndDanger: Story = {
  render: () => {
    const [showArchived, setShowArchived] = useState(false);
    const [sortBy, setSortBy] = useState<readonly string[]>(['updated']);
    const [lastAction, setLastAction] = useState('Chưa chọn lệnh');

    const entries: ReadonlyArray<G.DropdownMenuEntry> = [
      {
        kind: 'section',
        id: 'actions',
        label: 'Thao tác ghi chú',
        items: [
          { id: 'rename', label: 'Đổi tên', description: 'Cập nhật tiêu đề hiển thị trong cây tệp', iconSource: HeroPencil, shortcut: ['F2'] },
          { id: 'copy-link', label: 'Sao chép liên kết', iconSource: HeroDocumentDuplicate, shortcut: ['ctrl', 'C'], badge: 2 },
          {
            id: 'move',
            label: 'Chuyển thư mục',
            iconSource: HeroFolder,
            submenu: [
              { id: 'move-services', label: 'Dịch vụ' },
              { id: 'move-customers', label: 'Khách hàng' },
            ],
          },
          { id: 'locked', label: 'Xuất PDF', isDisabled: true },
        ],
      },
      {
        kind: 'switch',
        id: 'archived',
        label: 'Hiện mục đã lưu trữ',
        description: 'Bao gồm các ghi chú đã ngừng áp dụng',
        iconSource: HeroEye,
        isSelected: showArchived,
        onChange: setShowArchived,
      },
      {
        kind: 'section',
        id: 'sort',
        label: 'Sắp xếp theo',
        selection: { mode: 'single', selectedIds: sortBy, onChange: setSortBy },
        items: [
          { id: 'updated', label: 'Cập nhật gần nhất' },
          { id: 'name', label: 'Tên theo bảng chữ cái' },
        ],
      },
      {
        kind: 'section',
        id: 'danger',
        items: [
          { id: 'delete', label: 'Xoá ghi chú', iconSource: HeroTrash, tone: 'danger' },
        ],
      },
    ];

    return (
      <G.Stack gap="row">
        <G.DropdownMenu
          trigger={<G.Button variant="border">Tuỳ chọn ghi chú</G.Button>}
          entries={entries}
          onAction={setLastAction}
        />
        <G.Text role="caption" tone="muted">
          Lệnh gần nhất: {lastAction} (Lưu trữ: {showArchived ? 'Bật' : 'Tắt'})
        </G.Text>
      </G.Stack>
    );
  },
};

export const OpenByDefault: Story = {
  render: () => (
    <div style={{ minHeight: '18rem' }}>
      <G.DropdownMenu
        defaultOpen
        trigger={<G.Button variant="border">Mở sẵn</G.Button>}
        entries={[
          { id: 'edit', label: 'Chỉnh sửa', iconSource: HeroPencil, onAction: noop },
          { id: 'copy', label: 'Nhân bản', iconSource: HeroDocumentDuplicate, onAction: noop },
          { id: 'delete', label: 'Xoá bỏ', iconSource: HeroTrash, tone: 'danger', onAction: noop },
        ]}
      />
    </div>
  ),
};

/** An avatar as a row's mark keeps its small step, so two wide initials stay whole. */
export const AvatarMarks: Story = {
  render: () => (
    <div style={{ minHeight: '14rem' }}>
      <G.DropdownMenu
        defaultOpen
        trigger={<G.Button variant="border">Workspace</G.Button>}
        entries={['Hoa Mộc Spa', 'Minh Quân Vũ'].map((name) => ({ id: name, label: name, mark: <G.Avatar name={name} size="sm" tone="accent" isDecorative />, onAction: noop }))}
      />
    </div>
  ),
};
