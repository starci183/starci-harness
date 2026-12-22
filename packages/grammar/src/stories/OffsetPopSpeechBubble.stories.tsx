import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import * as G from '../offset-pop/index.js';

/** Every voice and state of `SpeechBubble`. The words on screen are Vietnamese; the English of each is in the comment beside it. */
const meta: Meta = { title: 'Offset Pop/SpeechBubble', globals: { grammarFamily: 'offset-pop' } };
export default meta;
type Story = StoryObj;

/** The four voices, on both sides: the shape says how it was said. */
export const Voices: Story = {
  render: () => (
    <G.Stack gap="row">
      <G.SpeechBubble text="Tối nay 8 giờ ôn mảng nha mọi người" /> {/* Arrays at 8 tonight, everyone */}
      <G.SpeechBubble voice="think" typingLabel="Huy đang soạn tin" /> {/* Huy is writing */}
      <G.SpeechBubble voice="shout" text="Chuỗi 12 ngày rồi đó!" labels={{ shout: 'reo lên' }} /> {/* A 12 day streak! */}
      <G.SpeechBubble voice="whisper" text="đang trong lớp, tớ nhắn nhỏ thôi nha" labels={{ whisper: 'thì thầm' }} /> {/* in class, keeping it quiet */}
      <G.SpeechBubble side="end" text="Tớ cũng vậy, hai cái nhìn y nhau" status={{ kind: 'receipt', state: 'seen', label: 'Đã xem' }} /> {/* Me too, they look alike · Seen */}
      <G.SpeechBubble side="end" voice="shout" text="Tớ tham gia!" /> {/* I am in! */}
      <G.SpeechBubble side="end" voice="whisper" text="chỉ nói riêng nhé" /> {/* between us */}
    </G.Stack>
  ),
};

const Reacted = () => {
  const [count, setCount] = useState(1);
  return (
    <G.Stack gap="row">
      {/* Fine, but I am stuck on map and forEach */}
      <G.SpeechBubble hasTail={false} text="Ok, mà tớ còn kẹt chỗ này" />
      <G.SpeechBubble body={<>Chỗ <G.Code>map</G.Code> với <G.Code>forEach</G.Code> đó</>} reactions={[{ emoji: '❤️', count, mine: count - 1 }]} onReact={() => setCount(count + 1)} />
    </G.Stack>
  );
};

/** A run of two: only the last has the tail; a sticker of reactions on the corner; inline content through `body`. */
export const RunAndReactions: Story = { render: () => <Reacted /> };

/** A failed send, a long Vietnamese word, a long text that asked to be shouted (it is said), and loading. */
export const States: Story = {
  render: () => (
    <G.Stack gap="row">
      {/* Not sent · tap to retry */}
      <G.SpeechBubble side="end" text="Gửi bài lên rồi nha" status={{ kind: 'transport', state: 'failed', label: 'Chưa gửi được' }} />
      <G.SpeechBubble text="Nghiêngnghiêngnghiêngnghiêngnghiêngnghiêngnghiêngnghiêngnghiêngnghiêng" />
      <G.SpeechBubble voice="shout" text="Câu này dài hơn bốn mươi ký tự nên bong bóng nói thường thay vì reo lên" />
      <G.SpeechBubble isLoading />
      <G.SpeechBubble isLoading side="end" />
    </G.Stack>
  ),
};
