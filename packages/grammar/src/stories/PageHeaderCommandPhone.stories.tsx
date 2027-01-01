import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';
import { EllipsisGlyph } from './fixtures.js';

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

const DESCRIPTION = 'Everyone who wrote to you or bought from you, the newest first.';

/** The description stands 4 under the title whatever stands at the end of the title's line: nothing, a button, an icon button. */
export const DescriptionUnderTheTitle: Story = {
  render: () => (
    <G.Stack gap="section">
      <G.Page header={{ title: 'Customers', description: DESCRIPTION }}>{null}</G.Page>
      <G.Page header={{ title: 'Customers', description: DESCRIPTION, actions: <G.Button variant="primary">Add customer</G.Button> }}>{null}</G.Page>
      <G.Page header={{ title: 'Customers', description: DESCRIPTION, meta: '128 people', actions: <G.Button variant="primary">Add customer</G.Button> }} isLoading>{null}</G.Page>
      <G.Page header={{ title: 'Customers', description: DESCRIPTION, actions: <G.IconButton label="More" source={EllipsisGlyph} /> }}>{null}</G.Page>
      <G.Page header={{ title: 'Customers', meta: '128 people', actions: <G.Button>Export</G.Button> }}>{null}</G.Page>
      <G.Page header={{ title: 'Customers', description: DESCRIPTION, actions: <G.Button>Export every customer as a file</G.Button> }}>{null}</G.Page>
    </G.Stack>
  ),
};
