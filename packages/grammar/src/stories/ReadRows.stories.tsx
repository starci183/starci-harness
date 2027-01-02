import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../core/index.js';
import * as E from '../core/ext/recharts/index.js';

/** One page of a workspace: rows with a command, rows that are only read, rows that are pressed, and bars that say their own values. */
const meta: Meta = { title: 'Catalog/Read rows and said bars', parameters: { layout: 'fullscreen' } };
export default meta;
type Story = StoryObj;

const noop = () => undefined;
const PEOPLE = ['Mai Phương', 'Quốc Bảo', 'Thu Hà'];
const WAITING: readonly G.ListRowData[] = PEOPLE.slice(0, 2).map((name) => ({ id: `w-${name}`, title: `Phiếu của ${name}`, description: "Chờ từ 08:12", action: { label: "Xem", press: noop } }));
const TODAY: readonly G.ListRowData[] = PEOPLE.map((name) => ({ id: `t-${name}`, title: name, description: 'Trả sách lúc 09:30' }));
const BOOKS: readonly G.ListRowData[] = PEOPLE.map((name) => ({ id: `b-${name}`, title: `Sách ${name} mượn`, description: 'Mở để xem', href: `#${name}` }));
const DAYS = [1, 1.5, 0.5, 2, 1, 0.5, 3].map((value, index) => ({ day: `Ngày ${String(index + 1)}`, value }));
const million = (value: number): string => `${value.toLocaleString('vi-VN')} tr`;

const Scene = () => (
  <G.Page chrome="panes">
    <G.PaneGrid label="Tổng quan" areas={['main']}>
      <G.Pane area="main" label="Tổng quan">
        <G.PaneSection align="center"><G.PaneHeader headingLevel={1} title="Tổng quan" /></G.PaneSection>
        <G.PaneSection>
          <G.Section title="Chờ bạn" kind="list" items={WAITING} empty={null} />
          <G.Section title="Hôm nay" kind="list" items={TODAY} empty={null} />
          <G.Section title="Sách đang mượn" kind="list" items={BOOKS} empty={null} />
          <G.Section title="Tiền phạt bảy ngày"><E.BarChart data={DAYS} xKey="day" yKey="value" quiet highlightLast showValues formatY={million} height={180} ariaLabel="Tiền phạt mỗi ngày" emptyLabel="Chưa có" /></G.Section>
          <G.Section title="Lượt mượn, so với mức đặt ra"><E.BarChart data={DAYS} xKey="day" yKey="value" quiet highlightLast showValues capacity={{ value: 1.6, label: 'Mức 1,6 tr' }} formatY={million} height={200} ariaLabel="Lượt mượn mỗi ngày" emptyLabel="Chưa có" /></G.Section>
        </G.PaneSection>
      </G.Pane>
    </G.PaneGrid>
  </G.Page>
);

/** The lists of one page are one look: a line between rows that are read as between rows with a command; rows that are pressed fill under the pointer instead. */
export const CoreLight: Story = { globals: { grammarFamily: 'core', grammarTheme: 'light' }, render: () => <Scene /> };
export const CoreDark: Story = { globals: { grammarFamily: 'core', grammarTheme: 'dark' }, render: () => <Scene /> };
