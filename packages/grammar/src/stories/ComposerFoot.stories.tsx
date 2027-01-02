import { useState } from 'react';
import { HeroServer, HeroAdjustmentsHorizontal, HeroSparkles } from '../core/leaf/Icon/heroicons.js';
import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';

/** The foot of a message field: who answers at its start, the commands and the send at its end; and a group of choices that stands inside a choice. */
const meta: Meta = { title: 'Catalog/Composer foot', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

const noop = () => undefined;
const KEYS = [{ id: 'auto', label: 'Tự chọn', description: 'Loại vừa đủ cho từng việc' }, { id: 'hard', label: 'Loại lớn', description: 'Việc khó, trả lời chậm hơn' }];
const AGENTS = [{ id: 'code', label: 'Claude Code', description: 'Còn 62% gói', logo: G.claudeCodeLogo }, { id: 'codex', label: 'Codex', description: 'Còn 88% gói', logo: G.codexLogo }, { id: 'gravity', label: 'Antigravity', description: 'Chưa đăng nhập trên máy này', logo: G.antigravityLogo, isDisabled: true }];
const DESKS = [{ id: 'desk', label: 'Máy bàn ở quầy thư viện tầng hai', description: 'Đang mở' }, { id: 'laptop', label: 'Máy xách tay', description: 'Máy đang tắt', isDisabled: true }];

const Composer = ({ first, isOpen, isPair, value }: { readonly first: string; readonly isOpen?: boolean; readonly isPair?: boolean; readonly value?: string }) => {
  const [id, setId] = useState(first);
  const all = [...KEYS, ...DESKS];
  const selection = { mode: 'single' as const, selectedIds: [id], onChange: (ids: readonly string[]) => setId(ids[0] ?? id) };
  const isDesk = DESKS.some((desk) => desk.id === id);
  const picker = (
    <G.DropdownMenu
      placement="top start"
      phoneSheet={{ title: 'AI nào trả lời?', closeLabel: 'Đóng' }}
      {...(isOpen === true ? { defaultOpen: true } : {})}
      trigger={<G.Button endCaret startContent={<G.Icon source={isDesk ? HeroServer : HeroSparkles} usage="control" />}>{all.find((one) => one.id === id)?.label ?? ''}</G.Button>}
      entries={[
        { kind: 'section', id: 'keys', label: 'Khóa của thư viện', selection, items: KEYS.map((one) => ({ ...one, iconSource: HeroSparkles })) },
        { kind: 'section', id: 'desks', label: 'Máy của bạn', selection, items: DESKS.map((one) => ({ ...one, iconSource: HeroServer })) },
        { id: 'manage', label: 'Quản lý khóa và máy', iconSource: HeroAdjustmentsHorizontal, onAction: noop },
      ]}
    />
  );
  const desk = (
    <G.DropdownMenu
      placement="top start"
      phoneSheet={{ title: 'Trả lời ở đâu?', closeLabel: 'Đóng' }}
      trigger={<G.Button endCaret startContent={<G.Icon source={HeroServer} usage="control" />}>Máy chung của thư viện</G.Button>}
      entries={[{ kind: 'section', id: 'places', label: 'Máy của bạn', selection: { mode: 'single', selectedIds: ['shared'], onChange: noop }, items: [{ id: 'shared', label: 'Máy chung của thư viện', iconSource: HeroServer }] }]}
    />
  );
  const agent = (
    <G.DropdownMenu
      placement="top start"
      phoneSheet={{ title: 'AI nào trên máy này?', closeLabel: 'Đóng' }}
      trigger={<G.Button endCaret startBrand={AGENTS.find((one) => one.id === first)?.logo ?? G.antigravityLogo}>{AGENTS.find((one) => one.id === first)?.label ?? 'Antigravity'}</G.Button>}
      entries={[{ kind: 'section', id: 'agents', label: 'AI trên máy này', selection: { mode: 'single', selectedIds: [first], onChange: noop }, items: AGENTS }]}
    />
  );
  return <G.Textarea label="Tin nhắn" isLabelHidden placeholder="Hỏi về sách, lịch, phiếu mượn" {...(value === undefined ? {} : { defaultValue: value })} onSubmitShortcut={noop} footStart={isPair === true ? <>{desk}{AGENTS.some((one) => one.id === first) ? agent : picker}</> : picker} endActions={<G.IconButton glyph="attach" label="Đính kèm" onPress={noop} />} send={{ label: 'Gửi', onPress: noop }} />;
};

const RIGHTS = [{ value: 'read', label: 'Xem sách' }, { value: 'lend', label: 'Cho mượn' }, { value: 'money', label: 'Thu tiền phạt' }];
const Nested = () => (
  <G.RadioGroup
    label="Người mới vào bằng cách nào" name="join" defaultValue="open"
    options={[
      { value: 'open', label: 'Ai có đường dẫn cũng vào được', description: 'Người mới có ngay các quyền dưới đây.', reveal: (
        <G.Stack gap="row">
          <G.CheckboxGroup label="Quyền của người mới" name="rights" options={RIGHTS} defaultValue={['read']} />
          <G.RadioGroup label="Thời hạn" name="term" appearance="plain" defaultValue="month" options={[{ value: 'month', label: 'Một tháng' }, { value: 'year', label: 'Một năm' }]} />
        </G.Stack>
      ) },
      { value: 'ask', label: 'Chờ người quản lý đồng ý', description: 'Không ai vào khi chưa được duyệt.' },
    ]}
  />
);

const Scene = ({ isOpen = false }: { readonly isOpen?: boolean }) => (
  <G.Stack gap="section">
    <Nested />
    <Composer first="desk" />
    <Composer first="desk" isPair />
    <Composer first="code" isPair />
    <Composer first="codex" isPair />
    <Composer first="gravity" isPair />
    <Composer first="auto" value={'Tìm giúp những cuốn sách về lịch sử vùng đất phương Nam còn trên kệ, rồi soạn một tin nhắn gửi bạn đọc đang chờ'} />
    <G.Textarea label="Tin nhắn" isLabelHidden isLoading onSubmitShortcut={noop} footStart={<span />} />
    <Composer first="auto" isOpen={isOpen} />
  </G.Stack>
);

export const CoreLight: Story = { globals: { grammarFamily: 'core', grammarTheme: 'light' }, render: () => <G.SurfaceCard><Scene isOpen /></G.SurfaceCard> };
export const CoreDark: Story = { globals: { grammarFamily: 'core', grammarTheme: 'dark' }, render: () => <G.SurfaceCard><Scene /></G.SurfaceCard> };
/** The composer on the grey of a page, in a pane with no white of its own and straight on it, beside the white pane: raised there, filled here. */
const Grounds = () => (
  <G.Page chrome="panes"><G.PaneGrid label="Hỏi đáp" areas={{ base: ['list room'] }} columns={{ base: ['list', 'fill'] }}>
    <G.Pane area="list" content="chat" label="Hỏi trợ lý">
      <G.ChatFrame label="Tin nhắn" header={<G.PaneHeader headingLevel={2} title="Trợ lý" />} footer={<Composer first="auto" />}><G.MessageBubble author="Trợ lý" body="Bạn muốn tìm sách nào?" /></G.ChatFrame>
    </G.Pane>
    <G.Pane area="room" content="chat" label="Cả nhóm">
      <G.ChatFrame label="Tin nhắn của nhóm" header={<G.PaneHeader headingLevel={2} title="Cả nhóm" />} footer={<Composer first="auto" />}><G.MessageBubble author="Hà Phạm" body="Kệ số ba vừa có sách mới." /></G.ChatFrame>
    </G.Pane>
  </G.PaneGrid></G.Page>
);
export const GroundsLight: Story = { globals: { grammarFamily: 'core', grammarTheme: 'light' }, parameters: { layout: 'fullscreen' }, render: () => <Grounds /> };
export const GroundsDark: Story = { globals: { grammarFamily: 'core', grammarTheme: 'dark' }, parameters: { layout: 'fullscreen' }, render: () => <Grounds /> };
export const Phone: Story = { globals: { grammarFamily: 'core', grammarTheme: 'light' }, parameters: { layout: 'fullscreen' }, render: () => <div style={{ padding: 16, background: 'var(--surface)' }}><G.Stack gap="section"><Composer first="desk" isPair /><Composer first="code" isPair /><Composer first="codex" isPair /><Composer first="gravity" isPair /></G.Stack></div> };
export const OffsetPop: Story = { globals: { grammarFamily: 'offset-pop' }, render: () => <Scene /> };
