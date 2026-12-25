import { useState } from 'react';
import { Avatar, ChatFrame, Markdown, Narration, Page, PaneHeader, ReplyTray, SpeakerTag, SpeechBubble, Stack } from '../../../offset-pop/index.js';

const noop = (): void => undefined;

const compared = `- **I want pho.** Đúng, nhưng hơi cộc.
- **I'd like pho, please.** Lịch sự, quán nào cũng dùng được.`;

export const TalkPage = () => {
  const [isWriting, setIsWriting] = useState(false);
  const [draft, setDraft] = useState('');
  return (
    <Page chrome="bleed">
      <ChatFrame
        label="Trò chuyện với Mia"
        header={<Stack gap="row" measure="reading"><PaneHeader headingLevel={1} mark={<Avatar name="Mia" isDecorative />} title="Mia" description="Còn 7 câu hỏi hôm nay" back={{ label: 'Về đường học', onPress: noop, placement: 'always' }} /></Stack>}
        footer={(
          <Stack gap="row" measure="reading">
            {isWriting
              ? <ReplyTray mode="compose" placeholder="Hỏi Mia một câu" value={draft} onValueChange={setDraft} onSend={noop} onSuggestions={() => { setIsWriting(false); }} labels={{ message: 'Câu hỏi', send: 'Gửi', suggestions: 'Câu gợi ý' }} />
              : <ReplyTray mode="replies" label="Hỏi tiếp" onReply={noop} onCompose={() => { setIsWriting(true); }} labels={{ compose: 'Tự viết' }} replies={[{ id: 'try', label: 'Cho mình thử một câu', isPrimary: true }, { id: 'say', label: 'Đọc thế nào?' }]} />}
          </Stack>
        )}
      >
        <Stack gap="row" measure="reading">
          <SpeechBubble voice="shout" text="Gọi phở giỏi quá!" labels={{ shout: 'Mia reo lên' }} />
          <SpeakerTag name="Mia" />
          <SpeechBubble side="end" text="Sao không nói I want pho hả Mia?" />
          <SpeechBubble text="Nói vậy cô bán phở vẫn hiểu, chỉ là nghe hơi giống ra lệnh." />
          <SpeakerTag name="Mia" />
          <Narration><Markdown source={compared} /></Narration>
          <SpeechBubble side="end" text="À, thêm please là xinh hẳn!" />
        </Stack>
      </ChatFrame>
    </Page>
  );
};
