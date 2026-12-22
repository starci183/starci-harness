import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../offset-pop/index.js';

/** `SpeakerTag`: the face and name under the tail of the last bubble of a run. */
const meta: Meta = { title: 'Offset Pop/SpeakerTag', globals: { grammarFamily: 'offset-pop' } };
export default meta;
type Story = StoryObj;

export const States: Story = {
  render: () => (
    <G.Stack gap="row">
      <G.SpeechBubble text="Mình ôn mảng nhé" /> {/* Let us review arrays */}
      <G.SpeakerTag name="Trần Thu Hà" time="19:04" />
      <G.SpeechBubble text="Để mình xem bài nộp" /> {/* Let me read your work */}
      <G.SpeakerTag name="Trợ lý" isAgent time="20:14" />
      <G.SpeakerTag name="Nguyễn Hoàng Bảo Ngọc Minh Châu Phương Thảo" time="20:15" />
      <G.SpeakerTag name="Lan" isLoading />
    </G.Stack>
  ),
};
