import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';
import { HeroBars3, HeroDocumentText, HeroLink } from '../core/leaf/Icon/heroicons.js';
import { HeroHashtag } from './heroicons.js';
import { COMMANDS, RIBBON, RIBBON_BOTTOM, SWITCHER_ITEMS, TREE, glyph } from './vaultFixtures.js';

/**
 * THE VAULT PARTS (0.64.43). The Common parts of a page that works like a notes vault: `Ribbon` (the glyph column, a `Tooltip` after each
 * button), `FileTree` (folders, notes and records; carets at the row end; drag to move, the menu by right click, long press or the more
 * button, rename in place), `NoteTabs`, `SidePanel`, `StatusBar`, `VaultFrame` (the shell: resizable and collapsible side panes, sheets on a
 * phone) and the items mode of `CommandPalette` (a quick switcher and a command palette that filter themselves, accents ignored) with
 * `useHotkey`. Every word is the app's (Vietnamese here). The family and light or dark come from the Storybook toolbar.
 */
const meta: Meta = { title: 'Vault/Parts (0.64.43)', parameters: { layout: 'padded', grammar: { minHeight: '36rem' } } };
export default meta;
type Story = StoryObj;

const Frame = ({ children, height = '24rem', width = '18rem' }: { readonly children: React.ReactNode; readonly height?: string; readonly width?: string }) => (
  <div style={{ height, width, border: '1px solid var(--separator)', borderRadius: 'var(--grammar-radius-surface)', overflow: 'auto' }}>{children}</div>
);

export const Ribbon: Story = {
  render: () => {
    const [active, setActive] = useState('files');
    return (
      <Frame width="3.5rem">
        <G.Ribbon label="Thanh công cụ" items={RIBBON} bottomItems={RIBBON_BOTTOM} activeId={active} onSelect={setActive} />
      </Frame>
    );
  },
};

/** Every state of the tree: open and closed folders, the selected note, a failed note in danger, hints, the menu and rename; a drag or the menu's move entry moves the node. */
export const FileTree: Story = {
  render: () => {
    const [nodes, setNodes] = useState(TREE);
    const [selected, setSelected] = useState('n-price');
    const [expanded, setExpanded] = useState<readonly string[]>(['f-services', 'f-customers']);
    const [renaming, setRenaming] = useState<string | undefined>(undefined);
    const [log, setLog] = useState('');
    const rename = (list: readonly G.FileTreeNode[], id: string, name: string): G.FileTreeNode[] =>
      list.map((node) => (node.id === id ? { ...node, name } : node.children === undefined ? node : { ...node, children: rename(node.children, id, name) }));
    // A drop (or the menu's "Chuyển tới") moves the node for real, so the tree shows where it landed (0.64.44).
    const find = (list: readonly G.FileTreeNode[], id: string): G.FileTreeNode | undefined =>
      list.reduce<G.FileTreeNode | undefined>((found, node) => found ?? (node.id === id ? node : find(node.children ?? [], id)), undefined);
    const without = (list: readonly G.FileTreeNode[], id: string): G.FileTreeNode[] =>
      list.filter((node) => node.id !== id).map((node) => (node.children === undefined ? node : { ...node, children: without(node.children, id) }));
    const into = (list: readonly G.FileTreeNode[], target: string, moved: G.FileTreeNode): G.FileTreeNode[] =>
      list.map((node) => (node.id === target ? { ...node, children: [...(node.children ?? []), moved] } : node.children === undefined ? node : { ...node, children: into(node.children, target, moved) }));
    const move = (list: readonly G.FileTreeNode[], id: string, target: string): G.FileTreeNode[] => {
      const moved = find(list, id);
      return moved === undefined ? [...list] : into(without(list, id), target, moved);
    };
    return (
      <div style={{ display: 'flex', gap: '1.5rem' }}>
        <Frame>
          <G.FileTree
            label="Tệp"
            nodes={nodes}
            selectedId={selected}
            expandedIds={expanded}
            onExpandedChange={setExpanded}
            onOpen={(id) => setSelected(id)}
            onMove={(id, target) => {
              setNodes((now) => move(now, id, target));
              setLog(`chuyển ${id} vào ${target}`);
            }}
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
              setLog(`${action} ${id}`);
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
        <p role="status">{log}</p>
      </div>
    );
  },
};

export const FileTreeLoadingAndEmpty: Story = {
  render: () => (
    <div style={{ display: 'flex', gap: '1.5rem' }}>
      <Frame height="14rem">
        <G.FileTree label="Tệp" nodes={[]} isLoading />
      </Frame>
      <Frame height="14rem">
        <G.FileTree label="Tệp" nodes={[]} empty={<G.EmptyNotice message="Kho chưa có ghi chú nào." />} />
      </Frame>
    </div>
  ),
};

export const NoteTabs: Story = {
  render: () => {
    const [tabs, setTabs] = useState<readonly G.NoteTab[]>([
      { id: 'n-price', title: 'Bảng giá dịch vụ', icon: glyph(HeroDocumentText), isPinned: true },
      { id: 'n-facial', title: 'Quy trình chăm sóc da mặt cho khách lần đầu', icon: glyph(HeroDocumentText), isDirty: true },
      { id: 'n-vip', title: 'Chính sách khách hàng thân thiết', icon: glyph(HeroDocumentText) },
      { id: 'graph', title: 'Đồ thị', icon: glyph(HeroLink) },
      { id: 'n-welcome', title: 'Bắt đầu từ đây', icon: glyph(HeroDocumentText) },
    ]);
    const [active, setActive] = useState('n-facial');
    return (
      <Frame width="40rem" height="auto">
        <G.NoteTabs
          label="Ghi chú đang mở"
          tabs={tabs}
          activeId={active}
          onSelect={setActive}
          onClose={(id) => setTabs((now) => now.filter((tab) => tab.id !== id))}
          closeLabel={(title) => `Đóng ${title}`}
          pinnedLabel="Đã ghim"
          trailing={<G.IconButton variant="link" glyph="pencil" label="Ghi chú mới" />}
        />
      </Frame>
    );
  },
};

export const SidePanel: Story = {
  render: () => {
    const [active, setActive] = useState('backlinks');
    return (
      <Frame>
        <G.SidePanel
          label="Bảng bên"
          activeId={active}
          onSelect={setActive}
          tabs={[
            { id: 'backlinks', icon: glyph(HeroLink), label: 'Liên kết đến', count: 3, content: <G.Text>Chính sách khách hàng thân thiết, Bắt đầu từ đây, Quy trình chăm sóc da mặt</G.Text> },
            { id: 'outline', icon: glyph(HeroBars3), label: 'Mục lục', count: 4, content: <G.Text>Bảng giá dịch vụ · Chăm sóc da · Việc cần làm</G.Text> },
            { id: 'tags', icon: glyph(HeroHashtag), label: 'Thẻ', content: <G.Text>#gia #dich-vu/combo</G.Text> },
          ]}
        />
      </Frame>
    );
  },
};

export const StatusBar: Story = {
  render: () => (
    <Frame width="40rem" height="auto">
      <G.StatusBar
        label="Trạng thái"
        start={[{ id: 'links', content: '3 liên kết đến' }]}
        end={[
          { id: 'words', content: '214 từ' },
          { id: 'saved', content: 'Đã lưu', tone: 'success' },
          { id: 'sync', content: 'Đồng bộ lỗi, thử lại', tone: 'danger', onPress: () => undefined },
        ]}
      />
    </Frame>
  ),
};

/** The shell alone: ribbon, explorer, tabs over the centre, side panel, status bar; drag or key the pane edges; collapse with the head buttons; at 390 the panes are sheets. */
export const VaultFrame: Story = {
  render: () => (
    <div style={{ height: '32rem', border: '1px solid var(--separator)' }}>
      <G.VaultFrame
        label="Kiến thức"
        leftLabel="Tệp"
        rightLabel="Bảng bên"
        closeLabel="Đóng"
        ribbon={<G.Ribbon label="Thanh công cụ" items={RIBBON} activeId="files" onSelect={() => undefined} />}
        left={<G.FileTree label="Tệp" nodes={TREE} defaultExpandedIds={['f-services']} selectedId="n-price" />}
        centerHead={<G.NoteTabs tabs={[{ id: 'n-price', title: 'Bảng giá dịch vụ' }]} activeId="n-price" onSelect={() => undefined} onClose={() => undefined} />}
        center={<div style={{ padding: '1.5rem' }}><G.Text>Nội dung ghi chú.</G.Text></div>}
        right={<G.SidePanel activeId="a" onSelect={() => undefined} tabs={[{ id: 'a', icon: glyph(HeroLink), label: 'Liên kết đến', content: <G.Text>Không có liên kết.</G.Text> }]} />}
        status={<G.StatusBar end={[{ id: 'w', content: '0 từ' }]} />}
      />
    </div>
  ),
};

/** The quick switcher (Ctrl O) and the command palette (Ctrl P): the items mode filters itself; "bang gia" finds "Bảng giá dịch vụ". */
export const QuickSwitcher: Story = {
  render: () => {
    const [open, setOpen] = useState<'switcher' | 'commands' | null>(null);
    const [chosen, setChosen] = useState('none');
    G.useHotkey('mod+o', () => setOpen('switcher'));
    G.useHotkey('mod+p', () => setOpen('commands'));
    return (
      <>
        <G.Cluster gap="inline">
          <G.Button variant="border" endContent={<G.Kbd keys={['ctrl', 'O']} />} onPress={() => setOpen('switcher')}>Mở nhanh</G.Button>
          <G.Button variant="border" endContent={<G.Kbd keys={['ctrl', 'P']} />} onPress={() => setOpen('commands')}>Lệnh</G.Button>
        </G.Cluster>
        <p role="status">Đã chọn: {chosen}</p>
        <G.CommandPalette
          items={SWITCHER_ITEMS}
          placeholder="Tìm ghi chú hoặc bản ghi..."
          closeLabel="Đóng"
          empty={<G.EmptyNotice message="Không có ghi chú nào khớp." />}
          isOpen={open === 'switcher'}
          onOpenChange={(isOpen) => setOpen(isOpen ? 'switcher' : null)}
          onSelect={setChosen}
        />
        <G.CommandPalette
          items={COMMANDS}
          placeholder="Gõ tên lệnh..."
          closeLabel="Đóng"
          empty={<G.EmptyNotice message="Không có lệnh nào khớp." />}
          isOpen={open === 'commands'}
          onOpenChange={(isOpen) => setOpen(isOpen ? 'commands' : null)}
          onSelect={setChosen}
        />
      </>
    );
  },
};
