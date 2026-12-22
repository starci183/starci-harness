# Layout of offset-pop

How Offset Pop draws the places of [LAYOUT-7](../../ui/composition.md#layout-7-show-the-decision-fold-the-rest), then its whole pages to copy from. Offset Pop is for people who learn, play or
shop on a phone, a few minutes at a time. It is simpler than Core on purpose: **one screen asks one thing**. A Core page is never carried over; it is cut into screens.

## How a place is drawn

| Place | On Offset Pop |
| --- | --- |
| `open` | one thing: a sentence and its big button, or one list. Never a second region of the same weight |
| `open`, urgent | the whole screen says it: what happened as the title, what is safe, one button |
| `open`, many records | rows of a name and one line, the whole row pressed. No table, no column, no filter bar; a search field when the list is long |
| `setting` | a row that opens its own screen, or a `Switch` on the row |
| `accordion` | not used: what is not worth a row is another screen, or is left out |
| `dialog` | a yes or no, never a form |
| a form | one question a screen, "Tiếp tục", and the step it is on |

## Ground, width, density

- **Ground.** One white ground. Rows are told apart by the ink line and stand on the ground; the sticker (outline and shadow) belongs to a button, a field and a real object such as a course card.
- **Width.** `measure="reading"` everywhere, `narrow` for a question. A desk shows the same single column, with room at its sides.
- **Density.** One pink button and at most about five rows in a phone's first view. On a phone the button is as wide as the column (`size="lg" width="fill-narrow"`).
- **Words.** A title of a few words, one sentence under it. A second sentence is a sign of a second screen.

## The pages

| The page's job | Copy |
| --- | --- |
| choose what to do next | [List](#list) |
| do one thing | [Detail](#detail) |
| change a value | [Settings](#settings) |
| something is wrong | [Something broken](#something-broken) |
| ask for information | [Form](#form) |
| nothing yet | [Empty](#empty) |

## List

| Region | Place | Why |
| --- | --- | --- |
| the lessons | `open` | the one thing on the screen; a row says what it is and how long |
| search | `open` | one field; no filter beside it |

<!-- example:list -->
```tsx
import { useState } from 'react';
import { EmptyNotice, Page, SearchField, Section } from '@starci/grammar/offset-pop';

const lessons = [
  { id: 'greet', title: 'Chào hỏi', description: '6 phút, đã học' },
  { id: 'order', title: 'Gọi món', description: '8 phút, đang học dở' },
  { id: 'way', title: 'Hỏi đường', description: '7 phút' },
];
export const ListPage = () => {
  const [query, setQuery] = useState('');
  const rows = lessons.filter((lesson) => lesson.title.toLowerCase().includes(query.toLowerCase()));
  return (
    <Page measure="reading" header={{ title: 'Bài học' }}>
      <SearchField label="Tìm bài học" isLabelHidden placeholder="Tìm bài học" value={query} onValueChange={setQuery} />
      <Section
        kind="list"
        ariaLabel="Bài học"
        items={rows.map((lesson) => ({ ...lesson, href: `/lessons/${lesson.id}` }))}
        empty={<EmptyNotice mark="none" message="Không có bài nào khớp." actionLabel="Xoá ô tìm" actionVariant="border" onAction={() => { setQuery(''); }} />}
      />
    </Page>
  );
};
```

## Detail

| Region | Place | Why |
| --- | --- | --- |
| what is left, "Học tiếp" | `open` | the reader came to go on |
| new words, wrong answers | `page` | each is its own screen, named with its count |

<!-- example:detail -->
```tsx
import { Button, Page, Section, Stack, Text } from '@starci/grammar/offset-pop';

const noop = (): void => undefined;

export const DetailPage = () => (
  <Page measure="reading" header={{ breadcrumbs: { label: 'Đường dẫn', items: [{ id: 'all', label: 'Bài học', href: '/lessons' }, { id: 'order', label: 'Gọi món' }] }, title: 'Gọi món' }}>
    <Stack gap="row">
      <Text>Còn 3 câu nữa là xong bài này.</Text>
      <Button variant="primary" size="lg" width="fill-narrow" onPress={noop}>Học tiếp</Button>
    </Stack>
    <Section
      kind="list"
      ariaLabel="Phần khác của bài"
      empty={null}
      items={[
        { id: 'words', title: 'Từ mới', description: '12 từ', href: '/lessons/order/words' },
        { id: 'review', title: 'Câu làm sai', description: '2 câu', href: '/lessons/order/review' },
      ]}
    />
  </Page>
);
```

## Settings

| Region | Place | Why |
| --- | --- | --- |
| goal, account | `setting` | the row says the value and opens a screen |
| reminder | `setting` | on or off, changed in place |

<!-- example:settings -->
```tsx
import { useState } from 'react';
import { Page, Section, Switch } from '@starci/grammar/offset-pop';

export const SettingsPage = () => {
  const [isReminding, setIsReminding] = useState(true);
  return (
    <Page measure="reading" header={{ title: 'Cài đặt' }}>
      <Section
        kind="list"
        ariaLabel="Cài đặt"
        empty={null}
        items={[
          { id: 'goal', title: 'Mục tiêu mỗi ngày', description: '10 phút', href: '/settings/goal' },
          { id: 'remind', title: 'Nhắc học', description: '20:00 mỗi tối', actionPlacement: 'end', control: <Switch kind="compact" label="Nhắc học" isLabelHidden isSelected={isReminding} onSelectedChange={setIsReminding} /> },
          { id: 'account', title: 'Tài khoản', description: 'Minh Trần', href: '/settings/account' },
        ]}
      />
    </Page>
  );
};
```

## Something broken

| Region | Place | Why |
| --- | --- | --- |
| what happened, what is safe, "Nộp lại" | `open`, `urgent` | the screen has no other job until this is solved |

<!-- example:broken -->
```tsx
import { Button, Page, Stack, Text } from '@starci/grammar/offset-pop';

const noop = (): void => undefined;

export const BrokenPage = () => (
  <Page measure="reading" header={{ title: 'Chưa lưu được bài' }}>
    <Stack gap="row">
      <Text>Mạng bị ngắt lúc nộp. 8 câu của bạn vẫn còn trên máy, chuỗi 12 ngày chưa mất.</Text>
      <Button variant="primary" size="lg" width="fill-narrow" onPress={noop}>Nộp lại</Button>
    </Stack>
  </Page>
);
```

## Form

| Region | Place | Why |
| --- | --- | --- |
| one question and "Tiếp tục" | `open` | one answer at a time; the step tells how much is left |

<!-- example:form -->
```tsx
import { useState } from 'react';
import { Button, Form, Input, Page, Stack, Text } from '@starci/grammar/offset-pop';

const steps = [
  { id: 'name', title: 'Bạn tên gì?', hint: 'Tên này hiện trên bảng xếp hạng.' },
  { id: 'goal', title: 'Mỗi ngày học bao nhiêu phút?', hint: 'Đổi lại lúc nào cũng được.' },
];
export const FormPage = () => {
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const step = steps[index] ?? { id: 'name', title: '', hint: '' };
  return (
    <Page measure="narrow" header={{ title: step.title }}>
      <Form label={step.title} onSubmit={() => { setIndex((now) => Math.min(now + 1, steps.length - 1)); }}>
        <Stack gap="row">
          <Input key={step.id} id={step.id} name={step.id} label={step.title} isLabelHidden description={step.hint} value={answers[step.id] ?? ''} onValueChange={(value) => { setAnswers({ ...answers, [step.id]: value }); }} isRequired />
          <Button type="submit" variant="primary" size="lg" width="fill-narrow">Tiếp tục</Button>
          <Text tone="muted">{`Bước ${String(index + 1)} trên ${String(steps.length)}`}</Text>
        </Stack>
      </Form>
    </Page>
  );
};
```

## Empty

| Region | Place | Why |
| --- | --- | --- |
| nothing yet | `open` | the subject's own icon, one sentence, one way to start |

<!-- example:empty -->
```tsx
import { IconStar } from '@tabler/icons-react';
import { EmptyNotice, Page } from '@starci/grammar/offset-pop';

const noop = (): void => undefined;

export const EmptyPage = () => (
  <Page header={{ title: 'Từ đã lưu' }}>
    <EmptyNotice
      scope="page"
      media={{ icon: IconStar }}
      message="Chưa lưu từ nào"
      description="Bấm vào một từ khi đang học để giữ lại đây."
      actionLabel="Học bài đầu tiên"
      onAction={noop}
    />
  </Page>
);
```
