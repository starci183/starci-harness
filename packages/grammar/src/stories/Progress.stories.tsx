import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';

const meta: Meta = { title: 'Catalog/Progress', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

const Scene = () => (
  <G.Stack gap="row">
    <G.Progress label="Đồng bộ dữ liệu" value={68} tone="accent" />
    <G.Progress label="Hoàn tất kiểm tra" value={100} tone="success" />
    <G.Progress label="Tạm dừng xử lý" value={45} tone="warning" />
    <G.Progress label="Lỗi nhập tệp" value={20} tone="danger" />
    <G.Progress label="Thiết lập tài khoản" steps={{ total: 4, completed: 2 }} />
    <G.Progress label="Loading progress" isLoading />
  </G.Stack>
);

export const CoreLight: Story = { globals: { grammarFamily: 'core', grammarTheme: 'light' }, render: () => <Scene /> };
export const CoreDark: Story = { globals: { grammarFamily: 'core', grammarTheme: 'dark' }, render: () => <Scene /> };
export const OffsetPopLight: Story = { globals: { grammarFamily: 'offset-pop', grammarTheme: 'light' }, render: () => <Scene /> };
export const OffsetPopDark: Story = { globals: { grammarFamily: 'offset-pop', grammarTheme: 'dark' }, render: () => <Scene /> };

const ROWS = Array.from({ length: 3 }, (_, i) => ({ id: `r${i}`, title: `Platform ${i + 1}`, description: '0/3 items proven', href: `#r${i}` }));

export const ProgressAsRowControl: Story = {
  name: 'Progress as a row control',
  render: () => (
    <div data-host style={{ inlineSize: 390 }}>
      <G.Section
        kind="list"
        title="Milestone"
        items={ROWS.map((row, i) => ({ ...row, control: <G.Progress label={`Progress ${row.title}`} value={(i + 1) * 30} /> }))}
        empty={<G.EmptyNotice message="Empty" />}
      />
    </div>
  ),
};

ProgressAsRowControl.parameters = { ...{ grammar: { bleed: false } }, ...ProgressAsRowControl.parameters };
