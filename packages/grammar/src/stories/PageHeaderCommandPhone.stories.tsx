import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';

const meta: Meta = { title: 'Page/Page header command', parameters: { layout: 'fullscreen' } };
export default meta;
type Story = StoryObj;

/** A title of several lines, a fact line and one command: on a phone the command stands after the facts. */
export const LongTitleOneCommand: Story = {
  render: () => (
    <G.Page header={{ title: 'Lịch thu hoạch của trại Tấn Dũng theo từng ao, kèm sản lượng dự kiến và ngày giao', meta: 'Trại Tấn Dũng, việc lich-thu-hoach', actions: <G.Button>Xuất dữ liệu</G.Button> }}>
      <G.Text>Đơn DH0123</G.Text>
    </G.Page>
  ),
};
