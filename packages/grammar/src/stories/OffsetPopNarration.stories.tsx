import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../offset-pop/index.js';

/** `Narration` and the rule that sends content there (`splitSpeech`). */
const meta: Meta = { title: 'Offset Pop/Narration', globals: { grammarFamily: 'offset-pop' } };
export default meta;
type Story = StoryObj;

/* They differ in what they return. A list of two points, two lines of code, a closing line. */
const ANSWER = `Khác nhau ở thứ trả về.

1. map gom kết quả vào một mảng mới, dài bằng mảng cũ.
2. forEach chỉ chạy qua từng phần tử, luôn trả về undefined.`;

const Answer = () => {
  const parts = G.splitSpeech(ANSWER);
  return (
    <G.Stack gap="row">
      {parts.kind === 'bubble' ? <G.SpeechBubble text={parts.text} /> : parts.lead === undefined ? null : <G.SpeechBubble body={<G.MessageMarkdown source={parts.lead} />} />}
      <G.SpeakerTag name="Cô Mực" />
      {parts.kind === 'narration' ? (
        <G.Narration>
          <G.MessageMarkdown source={parts.rest} />
          <G.CodeBlock path="mang.js" code={'const gap = [1, 2, 3].map(x => x * 2)\nconst k = [1, 2, 3].forEach(x => x * 2)'} />
          <G.Text>Cần dùng kết quả thì chọn map.</G.Text> {/* Use map when you need the result */}
        </G.Narration>
      ) : null}
    </G.Stack>
  );
};

export const LongAnswer: Story = { render: () => <Answer /> };
export const Loading: Story = { render: () => <G.Narration isLoading /> };
