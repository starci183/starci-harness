import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';

/** The plus on a border button that makes a new thing, and the two answers of a narrow card in equal halves. */
const meta: Meta = { title: 'Catalog/Button pair', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

const Ask = ({ width, no, yes }: { readonly width: number; readonly no: string; readonly yes: string }) => (
  <div style={{ inlineSize: width, maxInlineSize: '100%' }}>
    <G.SurfaceCard>
      <G.Stack gap="inline">
        <G.Text>Nhắn lại cho 3 khách</G.Text>
        <G.Cluster gap="inline" justify="equal"><G.Button>{no}</G.Button><G.Button variant="primary">{yes}</G.Button></G.Cluster>
      </G.Stack>
    </G.SurfaceCard>
  </div>
);

const Scene = () => (
  <G.Stack gap="section">
    <div style={{ inlineSize: 220 }}><G.Button startGlyph="plus" width="fill">Cuộc trò chuyện mới</G.Button></div>
    <G.Button startGlyph="plus">Thêm khách</G.Button>
    <Ask width={336} no="Từ chối" yes="Duyệt" />
    <Ask width={336} no="Từ chối và xóa luôn đơn" yes="Duyệt" />
    <Ask width={900} no="Từ chối" yes="Duyệt" />
  </G.Stack>
);

export const CoreLight: Story = { globals: { grammarFamily: 'core', grammarTheme: 'light' }, render: () => <Scene /> };
export const OffsetPop: Story = { globals: { grammarFamily: 'offset-pop', grammarTheme: 'light' }, render: () => <Scene /> };
