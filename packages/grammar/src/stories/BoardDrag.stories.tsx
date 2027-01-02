import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { userEvent } from 'storybook/test';
import * as G from '../common/index.js';
import { Matrix } from './fixtures.js';
import { State } from './fixtures.js';

/**
 * A BOARD CARD THAT IS DRAGGED. Each column is one gray lane (the neutral recessed ground, white cards on it, the drop slot and the end band stay white). The card shows its grip (six dots) on hover and focus; while it is dragged it leaves an ORIGIN SLOT (a dashed, emptied place) where it stood and
 * travels as a lifted card (a soft shadow, no tilt); the stage under it opens a DROP SLOT (a dashed card-sized place with the stage's `dropHint`); the `endBand` is one more place
 * after the last stage, drawn only while dragging. `canDrop` answers `boardAllow`, `boardRefuse(reason)` or `boardNeedsData(kind)`: the last takes the drop but leaves the card where
 * it was and hands the app `onNeedsData` so it can ask (a booking time, the reason a lead was lost) and move the card itself once the person confirms. The keyboard path is Alt and an
 * arrow, held to the same answers.
 */
const meta: Meta = { title: 'Surfaces/Board drag and drop', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

type Stages = Readonly<Record<string, ReadonlyArray<string>>>;
const names: Readonly<Record<string, string>> = { ada: 'Ada Lovelace', bo: 'Bo Chen', cy: 'Cy Young', di: 'Di Prince' };

const Pipeline = ({ onAsk }: { readonly onAsk?: (kind: string) => void }) => {
  const [stages, setStages] = useState<Stages>({ new: ['ada', 'bo'], talking: ['cy'], booked: [], won: ['di'] });
  const [asked, setAsked] = useState('');
  const rows = (id: string) => (stages[id] ?? []).map((item) => ({ id: item, title: names[item] ?? item, description: 'From the web form' }));
  const columns: ReadonlyArray<G.BoardColumn> = [
    { id: 'new', title: 'New', count: rows('new').length, items: rows('new'), empty: <G.EmptyNotice message="Nothing new" /> },
    { id: 'talking', title: 'Talking', count: rows('talking').length, items: rows('talking'), empty: <G.EmptyNotice message="Nobody yet" /> },
    {
      id: 'booked',
      title: 'Booked',
      count: rows('booked').length,
      items: rows('booked'),
      empty: <G.EmptyNotice message="Nothing booked" />,
      dropHint: { title: 'Drop to book', detail: 'We will ask when the customer comes' },
      canDrop: () => G.boardNeedsData('booking'),
    },
    {
      id: 'won',
      title: 'Won',
      count: rows('won').length,
      items: rows('won'),
      empty: <G.EmptyNotice message="Nothing won" />,
      dropHint: { title: 'Drop to close' },
      canDrop: (move) => (move.fromColumnId === 'new' ? G.boardRefuse('Talk to the customer before closing') : G.boardAllow),
    },
  ];
  return (
    <>
      <G.Board
        label="Sales pipeline"
        columns={columns}
        endBand={{ id: 'lost', label: 'Drop here when the customer did not buy', canDrop: () => G.boardNeedsData('lost-reason') }}
        onMove={({ itemId, fromColumnId, toColumnId }) => setStages((current) => ({ ...current, [fromColumnId]: (current[fromColumnId] ?? []).filter((id) => id !== itemId), ...(toColumnId === 'lost' ? {} : { [toColumnId]: [...(current[toColumnId] ?? []), itemId] }) }))}
        onNeedsData={(_move, kind) => { setAsked(kind); onAsk?.(kind); }}
        moveLabels={{
          instructions: 'Alt and the left or right arrow move this card to the previous or next stage.',
          announce: (item, column) => `Moved ${item} to ${column}`,
          announceAsk: (item, column) => `Asking for details before moving ${item} to ${column}`,
        }}
      />
      <p data-asked={asked}>{asked === '' ? 'No question asked' : `Asking for: ${asked}`}</p>
    </>
  );
};

const boxOf = (root: ParentNode, selector: string): HTMLElement => {
  const found = root.querySelector<HTMLElement>(selector);
  if (found === null) throw new Error(`no element for ${selector}`);
  return found;
};
/** A script-made `DataTransfer` keeps `effectAllowed` at "none" (only a real drag may set it), which react-aria's drop places read as no drop: the picture's drag says "move" as a real one does. */
const asMove = (transfer: DataTransfer): DataTransfer => Object.defineProperty(transfer, 'effectAllowed', { configurable: true, get: () => 'move' });
const dragEvent = (type: string, transfer: DataTransfer) => new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: asMove(transfer) });
const settle = () => new Promise<void>((resolve) => { setTimeout(resolve, 50); });

/** Dragging a card: the origin slot where it stood, the drop slot with its hint in the stage under it, and the end band that appears only now. */
export const DragStates: Story = {
  render: () => <Pipeline />,
  play: async ({ canvasElement }) => {
    const columns = [...canvasElement.querySelectorAll<HTMLElement>('.starci-core-board-column')];
    const ada = boxOf(canvasElement, '[data-grammar-row-id="ada"]');
    const transfer = new DataTransfer();
    ada.dispatchEvent(dragEvent('dragstart', transfer));
    await settle();
    const booked = columns[2] as HTMLElement;
    const over = dragEvent('dragover', transfer);
    booked.dispatchEvent(over);
    ada.dispatchEvent(dragEvent('dragend', transfer));
  },
};

/** needsData: the drop is taken, the card stays where it was, and the app is asked for the booking; the end band asks for the reason a lead was lost. The keyboard asks the same. */
export const NeedsData: Story = {
  render: () => {
    const asked: string[] = [];
    return <Pipeline onAsk={(kind) => { asked.push(kind); }} />;
  },
  play: async ({ canvasElement }) => {
    const columns = [...canvasElement.querySelectorAll<HTMLElement>('.starci-core-board-column')];
    const cy = boxOf(canvasElement, '[data-grammar-row-id="cy"]');
    const transfer = new DataTransfer();
    cy.dispatchEvent(dragEvent('dragstart', transfer));
    await settle();
    const booked = columns[2] as HTMLElement;
    booked.dispatchEvent(dragEvent('dragover', transfer));
    booked.dispatchEvent(dragEvent('drop', transfer));
    // Alt and the right arrow on the card in the Booked column's neighbour asks the same question.
    const di = boxOf(canvasElement, '[data-grammar-row-id="di"]');
    di.focus();
    await userEvent.keyboard('{Alt>}{ArrowLeft}{/Alt}');
  },
};

/** The refused answer: a customer who was never talked to cannot be closed; the reason is written in the stage and announced. */
export const Refused: Story = {
  render: () => <Pipeline />,
  play: async ({ canvasElement }) => {
    const columns = [...canvasElement.querySelectorAll<HTMLElement>('.starci-core-board-column')];
    const bo = boxOf(canvasElement, '[data-grammar-row-id="bo"]');
    const transfer = new DataTransfer();
    bo.dispatchEvent(dragEvent('dragstart', transfer));
    await settle();
    const won = columns[3] as HTMLElement;
    const over = dragEvent('dragover', transfer);
    won.dispatchEvent(over);
    bo.dispatchEvent(dragEvent('dragend', transfer));
  },
};

/** The drag held mid-air: the origin slot, the drop slot with its hint in the stage under the pointer, and the end band. */
export const MidDrag: Story = {
  render: () => <Pipeline />,
  play: async ({ canvasElement }) => {
    const columns = [...canvasElement.querySelectorAll<HTMLElement>('.starci-core-board-column')];
    const ada = boxOf(canvasElement, '[data-grammar-row-id="ada"]');
    const transfer = new DataTransfer();
    ada.dispatchEvent(dragEvent('dragstart', transfer));
    await settle();
    (columns[2] as HTMLElement).dispatchEvent(dragEvent('dragover', transfer));
  },
};

/** Board cards and BoardCardGhost both own their card face through `BoardCardContext` (`ListRow` self-stamps `data-grammar-board-card="card" | "ghost"` with zero look props). */
export const CardAndGhostOwnership: Story = {
  render: () => {
    const ghostRow: G.ListRowData = {
      id: 'ghost-lead',
      title: 'Nguyễn Minh Châu — Wholesale quote for 120 boxes',
      description: 'Waiting for delivery schedule confirmation',
      leading: { avatar: { name: 'Nguyễn Minh Châu' } },
      action: { label: 'Call', press: () => undefined },
      actionPlacement: 'foot',
    };
    return (
      <G.Stack gap="section">
        <Pipeline />
        <div style={{ width: '18rem' }}>
          <G.BoardCardGhost row={ghostRow} />
        </div>
      </G.Stack>
    );
  },
  play: async ({ canvasElement }) => {
    const card = boxOf(canvasElement, '[data-grammar-board-column="new"] [data-grammar-row-id="ada"]');
    const ghost = boxOf(canvasElement, '[data-grammar-board-ghost="true"] [data-grammar-row-id="ghost-lead"]');
    if (card.getAttribute('data-grammar-board-card') !== 'card') throw new Error('expected board column card to carry data-grammar-board-card="card"');
    if (ghost.getAttribute('data-grammar-board-card') !== 'ghost') throw new Error('expected BoardCardGhost row to carry data-grammar-board-card="ghost"');
  },
};

/** Loading state: Board keeps column heads and draws card placeholders under shimmers. */
export const Loading: Story = {
  render: () => (
    <G.Board
      label="Loading sales pipeline"
      isLoading
      columns={[
        { id: 'new', title: 'New', items: [], empty: null },
        { id: 'talking', title: 'Talking', items: [], empty: null },
        { id: 'won', title: 'Won', items: [], empty: null },
      ]}
    />
  ),
};

const boardColumns: readonly G.BoardColumn[] = [
  {
    id: 'new',
    title: 'Mới tiếp nhận',
    count: 2,
    empty: 'Chưa có yêu cầu mới',
    items: [
      { id: 'c1', title: 'Nguyễn Minh Anh — Tư vấn gói Scale', description: 'Yêu cầu báo giá cho 15 nhân sự vận hành' },
      { id: 'c2', title: 'Trần Quốc Bảo — Kết nối Zalo OA', description: 'Cần hỗ trợ xác thực webhook sản phẩm' },
    ],
  },
  {
    id: 'review',
    title: 'Chờ phê duyệt',
    count: 1,
    empty: 'Không có hồ sơ chờ duyệt',
    items: [
      { id: 'c3', title: 'Công ty An Khang — Gia hạn năm', description: 'Đề xuất chiết khấu thanh toán theo quý' },
    ],
  },
];

export const BoardAndDrawerLoading: Story = {
  render: () => (
    <Matrix maxWidth={780}>
      <State label="Board — ready vs loading" direction="column">
        <G.Stack gap="section">
          <G.Board label="Quy trình xử lý yêu cầu" columns={boardColumns} />
          <G.Board label="Quy trình xử lý yêu cầu" columns={boardColumns} isLoading />
        </G.Stack>
      </State>
      <State label="Drawer — loading trigger state" direction="column">
        <G.Drawer
          title="Chi tiết hồ sơ khách hàng"
          description="Thông tin đồng bộ từ kênh chăm sóc"
          isLoading
          trigger={<G.Button variant="border">Mở ngăn chi tiết (đang tải)</G.Button>}
        >
          <G.Text>Đang tải lịch sử hội thoại và ghi chú vận hành.</G.Text>
        </G.Drawer>
      </State>
    </Matrix>
  ),
};

BoardAndDrawerLoading.parameters = { ...{ layout: 'padded' }, ...BoardAndDrawerLoading.parameters };

const LONG_STAGE = ['Count the towels', 'Call tomorrow\u2019s guests', 'Check the store room', 'Mend the lamp of room 2', 'Order massage oil', 'Print the price list', 'Wash the curtains'];

const LongBesideShort = ({ endBand }: { readonly endBand?: G.BoardEndBand }) => {
  const [stages, setStages] = useState<Stages>({ todo: LONG_STAGE, doing: ['Send the price list'], done: [] });
  const columns = Object.entries({ todo: 'To do', doing: 'Doing', done: 'Done' }).map(([id, title]): G.BoardColumn => {
    const items = (stages[id] ?? []).map((name) => ({ id: name, title: name, description: 'Nobody yet' }));
    return { id, title, count: items.length, items, empty: <G.EmptyNotice message="Nothing here" /> };
  });
  return (
    <G.Board
      label="Work"
      columns={columns}
      {...(endBand === undefined ? {} : { endBand })}
      onMove={({ itemId, fromColumnId, toColumnId }) => setStages((current) => ({ ...current, [fromColumnId]: (current[fromColumnId] ?? []).filter((id) => id !== itemId), [toColumnId]: [itemId, ...(current[toColumnId] ?? [])] }))}
    />
  );
};

/** At rest each lane is as tall as its cards. While a card is held every lane is as tall as the longest, so the last card of a long stage can be dropped straight across, below the cards of a short one. */
export const LongStageBesideShort: Story = { render: () => <LongBesideShort /> };

/** The last card of the long stage held beside the short one, below its cards: the lane under it takes the drop. */
export const LongStageMidDrag: Story = {
  render: () => <LongBesideShort />,
  play: async ({ canvasElement }) => {
    const last = boxOf(canvasElement, `[data-grammar-row-id="${LONG_STAGE.at(-1) ?? ''}"]`);
    const doing = boxOf(canvasElement, '[data-grammar-board-column="doing"]');
    const transfer = new DataTransfer();
    last.dispatchEvent(dragEvent('dragstart', transfer));
    await settle();
    last.scrollIntoView({ block: 'nearest' });
    const row = last.getBoundingClientRect();
    const lane = doing.getBoundingClientRect();
    document.elementFromPoint(lane.left + lane.width / 2, row.top + row.height / 2)?.dispatchEvent(dragEvent('dragover', transfer));
  },
};

const noop = (): void => undefined;

/** The work page of an app: the shell takes the screen and the board scrolls in its pane. */
const WorkPage = () => (
  <G.WorkspaceShell
    viewport="fixed"
    header={<G.TopBar position="static" brand={<G.IdentityLockup title="Studio" subtitle="Owner" />} actions={<G.Avatar name="Alex Morgan" size="md" onPress={noop} />} />}
    navigation={<G.Sidebar label="Workspace" groups={[{ id: 'main', items: [{ id: 'work', label: 'Work', href: '#work' }] }]} selectedKey="work" />}
    navigationLabel="Workspace navigation"
    navigationVisibility="wide"
    primaryLabel="Work"
    primary={
      <G.Page chrome="panes" layout="workspace" header={{ title: 'Work' }}>
        <G.PaneGrid label="Work" areas={['main']}>
          <G.Pane area="main" scroll label="Board"><G.PaneSection><LongBesideShort endBand={{ id: 'drop', label: 'Drop here to call it off' }} /></G.PaneSection></G.Pane>
        </G.PaneGrid>
      </G.Page>
    }
  />
);

/** A board taller than its pane, a card held: the end band stands at the foot of what is seen, over the cards, wherever the pane is scrolled. */
export const EndBandInTallBoard: Story = {
  parameters: { layout: 'fullscreen' },
  render: () => <WorkPage />,
  play: async ({ canvasElement }) => {
    boxOf(canvasElement, `[data-grammar-row-id="${LONG_STAGE[1] ?? ''}"]`).dispatchEvent(dragEvent('dragstart', new DataTransfer()));
    await settle();
  },
};

/** The same page at rest, to drag by hand. */
export const TallBoardAtRest: Story = { parameters: { layout: 'fullscreen' }, render: () => <WorkPage /> };
