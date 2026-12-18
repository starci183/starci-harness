import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';

const meta: Meta = { title: 'Catalog/SidenoteTerm', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

const Scene = () => (
  <G.Sidenotes
    title="Thuật ngữ trong đoạn"
    foldLabel={(count) => `Thuật ngữ (${count})`}
    narrow="inline"
    notes={[
      { id: 'sla', term: 'SLA', note: 'Cam kết thời gian phản hồi tối đa theo hợp đồng dịch vụ.' },
    ]}
  >
    <G.Text>
      Mỗi yêu cầu hỗ trợ đều được theo dõi theo chuẩn <G.SidenoteTerm id="sla">SLA</G.SidenoteTerm> đã ký với khách hàng.
    </G.Text>
  </G.Sidenotes>
);

export const CoreLight: Story = { globals: { grammarFamily: 'core', grammarTheme: 'light' }, render: () => <Scene /> };
export const CoreDark: Story = { globals: { grammarFamily: 'core', grammarTheme: 'dark' }, render: () => <Scene /> };
export const OffsetPopLight: Story = { globals: { grammarFamily: 'offset-pop', grammarTheme: 'light' }, render: () => <Scene /> };
export const OffsetPopDark: Story = { globals: { grammarFamily: 'offset-pop', grammarTheme: 'dark' }, render: () => <Scene /> };
