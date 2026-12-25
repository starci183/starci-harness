import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import * as G from '../offset-pop/index.js';
import { noop } from './fixtures.js';

/** The four modes of `ReplyTray`, and a whole chat on `ChatFrame`. Vietnamese words, English in the comments. */
const meta: Meta = { title: 'Offset Pop/ReplyTray', globals: { grammarFamily: 'offset-pop' } };
export default meta;
type Story = StoryObj;

/* Quick reply · I am in · Can we move to 9? · Send me the work · Write your own */
export const Replies: Story = {
  render: () => (
    <G.ReplyTray mode="replies" label="Đáp nhanh" onReply={noop} onCompose={noop} labels={{ compose: 'Tự viết' }}
      replies={[{ id: 'in', label: 'Tớ tham gia!', isPrimary: true }, { id: 'nine', label: 'Dời 9 giờ được không?' }, { id: 'send', label: 'Gửi tớ bài với' }]} />
  ),
};

const Question = () => {
  const [wrong, setWrong] = useState<readonly string[]>(['c']);
  return (
    <G.ReplyTray mode="choices" label="Chọn một đáp án" progress="Câu 3 trên 5" labels={{ wrong: 'chưa đúng' }} onChoose={(id) => { if (id !== 'b') setWrong([...wrong, id]); }}
      choices={[{ id: 'a', label: '[1, 2, 3]' }, { id: 'b', label: '[2, 4, 6]' }, { id: 'c', label: 'undefined' }].map((choice) => ({ ...choice, isWrong: wrong.includes(choice.id) }))} />
  );
};

/** The answers of a question; a wrong one stays, dashed and struck through. */
export const Choices: Story = { render: () => <Question /> };

const Writing = () => {
  const [draft, setDraft] = useState('');
  const [isSending, setSending] = useState(false);
  const [tries, setTries] = useState(0);
  const send = (text: string) => {
    setSending(true);
    setTimeout(() => {
      setSending(false);
      setTries(tries + 1);
      if (tries > 0) setDraft((now) => (now.trim() === text ? '' : now));
    }, 700);
  };
  return <G.ReplyTray mode="compose" placeholder="Nhắn gì đó…" value={draft} onValueChange={setDraft} onSend={send} isPending={isSending} onSuggestions={noop} labels={{ message: 'Tin nhắn', send: 'Gửi', suggestions: 'Câu gợi ý' }} />;
};

/** The words stay while the send runs, with only its key pending. The first send here fails and leaves them; the second arrives and takes them away. */
export const Compose: Story = { render: () => <Writing /> };
export const Stop: Story = { render: () => <G.ReplyTray mode="stop" label="Bước 3 trên 4" onStop={noop} labels={{ stop: 'Dừng lại' }} /> };
export const Loading: Story = { render: () => <G.ReplyTray mode="replies" label="" replies={[]} onReply={noop} isLoading /> };

/** A group chat: bubbles, tags and the tray on the one frame. */
export const Chat: Story = {
  render: () => (
    <div style={{ blockSize: '40rem' }}>
      <G.ChatFrame label="Tin nhắn" header={<G.PaneHeader title="Nhóm ôn JavaScript" description="Huy, Lan và bạn" />}
        footer={<G.ReplyTray mode="replies" label="Đáp nhanh" onReply={noop} replies={[{ id: 'in', label: 'Tớ tham gia!' }, { id: 'nine', label: 'Dời 9 giờ được không?' }]} />}>
        <G.ReplyStrip author="Huy" text="Tối nay 8 giờ ôn mảng nha" label="Trả lời tin của Huy" />
        <G.Quote source="Đề bài" text="Cộng tổng tiền trong giỏ hàng." />
        <G.SpeechBubble text="Tối nay 8 giờ ôn mảng nha mọi người" />
        <G.SpeakerTag name="Huy" time="19:02" />
        <G.SpeechBubble body={<><G.ReplyStrip author="Huy" text="Tối nay 8 giờ ôn mảng nha" label="Trả lời tin của Huy" /><G.MessageMarkdown source="Ok, mà tớ còn kẹt chỗ `map`" /></>} reactions={[{ emoji: '❤️', count: 1, mine: false }]} />
        <G.SpeakerTag name="Lan" time="19:04" />
        <G.SpeechBubble side="end" text="Tớ cũng vậy, hai cái nhìn y nhau" status={{ kind: 'receipt', state: 'seen', label: '19:05 · Đã xem' }} />
        <G.SpeechBubble voice="shout" text="Chuỗi 12 ngày rồi đó!" />
        <G.SpeakerTag name="Huy" time="19:06" />
        <G.SpeechBubble voice="think" typingLabel="Lan đang soạn tin" />
        <G.SpeakerTag name="Lan" />
      </G.ChatFrame>
    </div>
  ),
};
