# Layout of offset-pop

How Offset Pop draws the places of [LAYOUT-7](../../ui/composition.md#layout-7-show-the-decision-fold-the-rest), then its whole pages to copy from. Offset Pop is for people who learn, play or
shop on a phone, a few minutes at a time. It is simpler than Core on purpose: **one screen asks one thing**. A Core page is never carried over; it is cut into screens.

## A place or a job

Every screen is one of two (TOON-9). Decide which before arranging anything.

Choice `offset-pop.choose.screen`: which of the two a screen is. The first row that applies wins.

| Row | When | Screen | It carries |
| --- | --- | --- | --- |
| job | the reader does one thing and leaves: a question, its result, a finish, one field of a form | job | a way out, one main button at the bottom under the thumb, no navigation |
| place | the reader comes back to it to see where they are: the path, review, me | place | the bottom navigation (`BottomNav` in the shell's compact navigation), at most one `Ticket` |

## How a place of LAYOUT-7 is drawn

| Place | On Offset Pop |
| --- | --- |
| `open` | one thing: a ticket, a sentence and its big button, or one list. Never a second region of the same weight |
| `open`, urgent | the whole screen says it: what happened as the title, what is safe, one button |
| `open`, many records | rows of a name and one line, the whole row pressed. No table, no column, no filter bar; a search field when the list is long |
| `setting` | a row that opens its own screen, or a `Switch` on the row |
| `accordion` | not used: what is not worth a row is another screen, or is left out |
| `dialog` | a yes or no, never a form |
| `drawer` | a bottom sheet with its index tab, for more about one thing; a side drawer is another screen on a phone |
| a form | one question a screen, "Tiếp tục", and the step it is on |

## Ground, width, density

- **Ground.** One white ground. A list row, a notice, an empty and a failed state have no box (TOON-2); only a real object has one: a `Ticket` to enter, a sticker earned, a button, a field. A `SurfaceCard` is a calm object to read, flat.
- **Width.** `measure="reading"` everywhere, `narrow` for a question. A desk shows the same single column, with room at its sides.
- **Density.** One pink button, one ticket and at most about five rows in a phone's first view. On a phone the button is as wide as the column (`size="lg" width="fill-narrow"`).
- **Words.** A title of a few words, one sentence under it. A second sentence is a sign of a second screen.

## The pages

| The page's job | Screen | Copy |
| --- | --- | --- |
| choose what to do next | place | [List](#list) |
| do one thing | job | [Detail](#detail) |
| end a lesson | job | [Finish](#finish) |
| change a value | place | [Settings](#settings) |
| something is wrong | job | [Something broken](#something-broken) |
| ask for information | job | [Form](#form) |
| nothing yet | place | [Empty](#empty) |

A page that does not exist is `EmptyNotice scope="page"` with `media.systemPage="not-found"`: the family draws the broken road sign.

## List

A place: the app puts it in `WorkspaceShell` with `BottomNav` as the compact navigation. When the chapter is a path the reader walks, the list
gives way to `Journey`.

| Region | Place | Why |
| --- | --- | --- |
| the chapter's album | `open` | what is earned and what is left, at a glance; at most six, a longer chapter is a `Progress` |
| the ticket of the current lesson | `open` | the one way in and the one pink button |
| the other lessons | `open` | rows; the mark's shape says done (stamp), now (small ticket) or locked (dashed ring) |

<!-- example:list -->
```tsx
import { Page, Section, StickerAlbum, Ticket, type Sticker } from '@starci/grammar/offset-pop';

const noop = (): void => undefined;

const stickers: readonly Sticker[] = [
  { id: 'greet', label: 'Chào hỏi', glyph: 'Chào', shape: 'hexagon', tone: 'success' },
  { id: 'order', label: 'Gọi món', glyph: 'Món', shape: 'diamond', tone: 'warning' },
  { id: 'way', label: 'Hỏi đường', glyph: 'Phố', shape: 'circle', tone: 'accent' },
];

export const ListPage = () => (
  <Page measure="reading" header={{ title: 'Bài học' }}>
    <StickerAlbum items={stickers} earned={['greet']} label="Sổ dán: 1 trong 3 bài" labels={{ earned: 'đã dán', missing: 'chưa dán' }} />
    <Ticket kicker="Đang học" title="Gọi món" meta="Còn 3 câu, khoảng 4 phút" number={2} action={{ label: 'Học tiếp', onAction: noop }} />
    <Section
      kind="list"
      ariaLabel="Bài học"
      empty={null}
      items={[
        { id: 'greet', title: 'Chào hỏi', description: 'Đã xong', state: 'affirmative', href: '/lessons/greet' },
        { id: 'order', title: 'Gọi món', description: 'Đang học', edgeTone: 'accent', href: '/lessons/order' },
        { id: 'way', title: 'Hỏi đường', description: 'Mở khi xong bài 2', state: 'unavailable' },
      ]}
    />
  </Page>
);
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

## Finish

A job: no navigation. The stamp, the tear and the sticker follow one another within 1.8 s and the buttons answer from the first frame.

| Region | Place | Why |
| --- | --- | --- |
| the ticket, stamped, and the album | `open` | what was finished and what it earned; no points and no coins |
| the way on, the way out | `open` | at the bottom, under the thumb |

<!-- example:finish -->
```tsx
import { FinishScreen, type Sticker } from '@starci/grammar/offset-pop';

const noop = (): void => undefined;

const stickers: readonly Sticker[] = [
  { id: 'greet', label: 'Chào hỏi', glyph: 'Chào', shape: 'hexagon', tone: 'success' },
  { id: 'order', label: 'Gọi món', glyph: 'Món', shape: 'diamond', tone: 'warning' },
  { id: 'way', label: 'Hỏi đường', glyph: 'Phố', shape: 'circle', tone: 'accent' },
];

export const FinishPage = () => (
  <FinishScreen
    title="Xong bài Gọi món!"
    ticket={{ kicker: 'Đã học', title: 'Gọi món', meta: 'Đúng 7 trên 8 câu' }}
    album={{ items: stickers, earned: ['greet'], label: 'Sổ dán: 2 trong 3 bài', labels: { earned: 'đã dán', missing: 'chưa dán' } }}
    earnedId="order"
    note="Chuỗi 13 ngày. Hẹn gặp lại ngày mai."
    primaryAction={{ label: 'Học bài 3', onAction: noop }}
    secondaryAction={{ label: 'Để mai', href: '/lessons' }}
    labels={{ used: 'Xong' }}
  />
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
