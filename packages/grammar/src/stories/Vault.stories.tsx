import { useMemo, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';
import { KnowledgeGraph } from '../core/ext/graph/index.js';
import '../core/ext/graph/styles.css';
import { HeroDocumentText, HeroLink } from '../core/leaf/Icon/heroicons.js';
import { HeroHashtag, HeroShare } from './heroicons.js';
import { COMMANDS, GRAPH_LABELS, KNOWLEDGE_BOUNDS, KNOWLEDGE_EDGES, KNOWLEDGE_NODES, LOCAL_BOUNDS, LOCAL_EDGES, LOCAL_NODES, NOTE_TEXT, RIBBON, RIBBON_BOTTOM, SWITCHER_ITEMS, TREE, glyph } from './vaultFixtures.js';

/**
 * THE VAULT (0.64.43): every vault part wired together as an app would build its knowledge page. `VaultFrame` holds the `Ribbon`, the
 * `FileTree` explorer, the `NoteTabs` over the app's own note editor (a plain `Textarea` here: Grammar holds no rich text editor, 0.64.55) or the `KnowledgeGraph` (graph ext, 0.64.46), a `SidePanel` with the links in,
 * the outline and a compact local graph, and the `StatusBar`. Ctrl O opens the quick switcher and Ctrl P the commands (`CommandPalette` items
 * mode, `useHotkey`). Sample content of a spa: notes like "Bảng giá dịch vụ", records like "Facial cơ bản". At 390 the side panes are sheets.
 */
const meta: Meta = { title: 'Vault/Vault (0.64.43)', parameters: { layout: 'fullscreen' } };
export default meta;
type Story = StoryObj;

const NAMES = new Map<string, string>([
  ['n-price', 'Bảng giá dịch vụ'],
  ['n-facial', 'Quy trình chăm sóc da mặt'],
  ['n-vip', 'Chính sách khách hàng thân thiết'],
  ['n-welcome', 'Bắt đầu từ đây'],
  ['n-old', 'Bảng giá 2025 (cũ)'],
  ['r-facial', 'Facial cơ bản'],
  ['r-massage', 'Massage đá nóng 90 phút'],
  ['graph', 'Đồ thị'],
]);

const VaultPage = () => {
  const [place, setPlace] = useState('files');
  const [tabs, setTabs] = useState<readonly string[]>(['n-price', 'graph']);
  const [active, setActive] = useState('n-price');
  const [texts, setTexts] = useState<Readonly<Record<string, string>>>({ 'n-price': NOTE_TEXT });
  const [dirty, setDirty] = useState<ReadonlySet<string>>(new Set());
  const [side, setSide] = useState('backlinks');
  const [palette, setPalette] = useState<'switcher' | 'commands' | null>(null);
  const [sheet, setSheet] = useState<G.VaultSide | null>(null);
  G.useHotkey('mod+o', () => setPalette('switcher'));
  G.useHotkey('mod+p', () => setPalette('commands'));
  const open = (id: string) => {
    if (id.startsWith('f-')) return;
    setTabs((now) => (now.includes(id) ? now : [...now, id]));
    setActive(id);
    setSheet(null);
  };
  const text = texts[active] ?? `# ${NAMES.get(active) ?? active}\n\nGhi chú này chưa có nội dung.`;
  const words = useMemo(() => text.split(/\s+/).filter((word) => word !== '').length, [text]);
  const center =
    active === 'graph' ? (
      <KnowledgeGraph nodes={KNOWLEDGE_NODES} edges={KNOWLEDGE_EDGES} bounds={KNOWLEDGE_BOUNDS} labels={GRAPH_LABELS} onOpen={(node) => open(node.id)} />
    ) : (
      <G.Textarea
        label="Nội dung ghi chú"
        isLabelHidden
        value={text}
        onValueChange={(next) => {
          setTexts((now) => ({ ...now, [active]: next }));
          setDirty((now) => new Set(now).add(active));
        }}
      />
    );
  return (
    <div style={{ height: '100vh' }}>
      <G.VaultFrame
        label="Kiến thức"
        leftLabel="Tệp"
        rightLabel="Bảng bên"
        closeLabel="Đóng"
        sheet={sheet}
        onSheetChange={setSheet}
        ribbon={<G.Ribbon label="Thanh công cụ" items={RIBBON} bottomItems={RIBBON_BOTTOM} activeId={place} onSelect={(id) => (id === 'graph' ? open('graph') : setPlace(id))} />}
        left={<G.FileTree label="Tệp" nodes={TREE} defaultExpandedIds={['f-services', 'f-customers']} selectedId={active} onOpen={open} onMove={() => undefined} moveLabel="Chuyển tới" menuFor={() => [{ id: 'rename', label: 'Đổi tên' }, { id: 'delete', label: 'Xoá', tone: 'danger' }]} />}
        centerHead={
          <G.NoteTabs
            label="Ghi chú đang mở"
            tabs={tabs.map((id) => ({ id, title: NAMES.get(id) ?? id, icon: glyph(id === 'graph' ? HeroShare : HeroDocumentText), isDirty: dirty.has(id) }))}
            activeId={active}
            onSelect={setActive}
            onClose={(id) => {
              const rest = tabs.filter((tab) => tab !== id);
              setTabs(rest);
              if (id === active) setActive(rest.at(-1) ?? 'n-welcome');
            }}
            closeLabel={(title) => `Đóng ${title}`}
          />
        }
        center={center}
        right={
          <G.SidePanel
            label="Bảng bên"
            activeId={side}
            onSelect={setSide}
            tabs={[
              { id: 'backlinks', icon: glyph(HeroLink), label: 'Liên kết đến', count: 2, content: <G.Section kind="list" ariaLabel="Liên kết đến" empty={null} items={[{ id: 'n-vip', title: 'Chính sách khách hàng thân thiết', onPress: () => open('n-vip'), menu: { label: 'Thêm thao tác: Chính sách khách hàng thân thiết', entries: [{ id: 'open', label: 'Mở ở thẻ mới' }, { id: 'unlink', label: 'Bỏ liên kết' }] } }, { id: 'n-welcome', title: 'Bắt đầu từ đây', onPress: () => open('n-welcome'), menu: { label: 'Thêm thao tác: Bắt đầu từ đây', entries: [{ id: 'open', label: 'Mở ở thẻ mới' }] } }]} /> },
              { id: 'local', icon: glyph(HeroShare), label: 'Đồ thị cục bộ', content: <KnowledgeGraph compact nodes={LOCAL_NODES} edges={LOCAL_EDGES} bounds={LOCAL_BOUNDS} labels={GRAPH_LABELS} onOpen={(node) => open(node.id)} /> },
              { id: 'tags', icon: glyph(HeroHashtag), label: 'Thẻ', count: 2, content: <G.Text>#gia #dich-vu/combo</G.Text> },
            ]}
          />
        }
        status={
          <G.StatusBar
            label="Trạng thái"
            start={[{ id: 'links', content: '2 liên kết đến' }]}
            end={[
              { id: 'words', content: `${String(words)} từ` },
              dirty.has(active) ? { id: 'saved', content: 'Chưa lưu (Ctrl S)' } : { id: 'saved', content: 'Đã lưu', tone: 'success' },
            ]}
          />
        }
      />
      <G.CommandPalette items={SWITCHER_ITEMS} placeholder="Tìm ghi chú hoặc bản ghi..." closeLabel="Đóng" empty={<G.EmptyNotice message="Không có ghi chú nào khớp." />} isOpen={palette === 'switcher'} onOpenChange={(isOpen) => setPalette(isOpen ? 'switcher' : null)} onSelect={open} />
      <G.CommandPalette items={COMMANDS} placeholder="Gõ tên lệnh..." closeLabel="Đóng" empty={<G.EmptyNotice message="Không có lệnh nào khớp." />} isOpen={palette === 'commands'} onOpenChange={(isOpen) => setPalette(isOpen ? 'commands' : null)} onSelect={(id) => (id === 'open-graph' ? open('graph') : undefined)} />
    </div>
  );
};

export const Vault: Story = { render: () => <VaultPage /> };
