import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import * as G from '../common/index.js';
import { TREE } from './vaultFixtures.js';

/**
 * FileTree: hierarchical vault explorer for folders, notes, and records with expand/collapse,
 * selection, context menu, inline rename, drag-and-drop move, empty notice, and skeleton loading.
 */
const meta: Meta = {
  title: 'Vault/FileTree',
  parameters: { layout: 'padded' },
};
export default meta;

type Story = StoryObj;

const Frame = ({ children, height = '24rem' }: { readonly children: React.ReactNode; readonly height?: string }) => (
  <div style={{ height, width: '18rem', border: '1px solid var(--separator)', borderRadius: 'var(--grammar-radius-surface)', overflow: 'auto' }}>
    {children}
  </div>
);

export const Interactive: Story = {
  render: () => {
    const [nodes, setNodes] = useState(TREE);
    const [selected, setSelected] = useState('n-price');
    const [expanded, setExpanded] = useState<readonly string[]>(['f-services', 'f-customers']);
    const [renaming, setRenaming] = useState<string | undefined>(undefined);

    const rename = (list: readonly G.FileTreeNode[], id: string, name: string): G.FileTreeNode[] =>
      list.map((node) => (node.id === id ? { ...node, name } : node.children === undefined ? node : { ...node, children: rename(node.children, id, name) }));

    return (
      <Frame>
        <G.FileTree
          label="Tệp kho kiến thức"
          nodes={nodes}
          selectedId={selected}
          expandedIds={expanded}
          onExpandedChange={setExpanded}
          onOpen={setSelected}
          moveLabel="Chuyển tới"
          menuLabel="Thêm thao tác"
          renameLabel="Tên mới"
          menuFor={(node) => [
            ...(node.kind === 'folder' ? [{ id: 'new', label: 'Ghi chú mới trong thư mục' }] : [{ id: 'open-tab', label: 'Mở trong thẻ mới' }]),
            { id: 'rename', label: 'Đổi tên' },
            { id: 'delete', label: 'Xoá', tone: 'danger' as const },
          ]}
          onMenuAction={(id, action) => {
            if (action === 'rename') setRenaming(id);
          }}
          renamingId={renaming}
          onRename={async (id, name) => {
            setNodes((now) => rename(now, id, name));
            setRenaming(undefined);
            return 'done';
          }}
          onRenameCancel={() => setRenaming(undefined)}
        />
      </Frame>
    );
  },
};

export const Empty: Story = {
  render: () => (
    <Frame height="14rem">
      <G.FileTree
        label="Tệp kho kiến thức"
        nodes={[]}
        empty={<G.EmptyNotice message="Kho chưa có ghi chú nào." />}
      />
    </Frame>
  ),
};

export const Loading: Story = {
  render: () => (
    <Frame height="14rem">
      <G.FileTree label="Tệp kho kiến thức" nodes={[]} isLoading />
    </Frame>
  ),
};
