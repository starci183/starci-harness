# Layout of core

How Core draws the places of [LAYOUT-7](../../ui/composition.md#layout-7-show-the-decision-fold-the-rest), then its whole pages to copy from. LAYOUT-7 decides where a region goes in every
grammar; this file decides what it looks like there in a Core app. Core is for work: many records, many settings, long sessions on a desk.

## How a place is drawn

| Place | On Core |
| --- | --- |
| `open`, urgent | an `Alert` on top; what broke, what it costs, and one filled way out |
| `open`, waiting for a decision | first section of the page: one row per decision, its button at the end; one decision with facts to weigh is a `SurfaceCard kind="proposal"` |
| `open`, only read | on the grey ground: `Text`, `DescriptionList`, rows without an action |
| `open`, many records | `DataTable`, with search and filters above it; on a phone each value keeps its column name |
| `setting` | a row in one white surface: name, value, one command at the end; a long value wraps |
| `accordion` | closed rows in one white surface at the end of the page, each with its answer on the row |
| `dialog`, `drawer` | the editor of one value; the peek at one record of a list |

## Ground, width, density

- **Ground.** Words stand on the ground; white marks what can be pressed or worked in ([look](look.md#ground-and-surfaces)).
- **Width.** Rows, facts and fields take `measure="reading"`. A table, a board, a chart, key figures or cards take the default. A page with both takes the default when the table or the figures are
  its main job, and `reading` when they only support one object (the invoices of a plan). A short list under a wide table stays wide only when its rows carry a value worth reading across;
  otherwise it is a `DescriptionList`, whose value stands beside its name.
- **Density.** Up to four open regions in the first view. An overview with more regions orders them (broken, waiting, today, the rest) and lets the rest start below the first view: ordering
  is a placing decision, pushing something urgent down is not.
- **One filled button.** The page's primary goes to the oldest claim on the reader: the way out in the alert first, then the one decision that waits, then the page's create command. While one of the
  first two is on the page, the create command is `border`. Several decisions of equal weight are all `border`.

## The pages

| The page's job | Copy |
| --- | --- |
| find one of many, compare them | [List](#list) |
| decide about one thing | [Detail](#detail) |
| see and change values | [Settings](#settings) |
| something is wrong | [Something broken](#something-broken) |
| fill in and send | [Form](#form) |
| nothing yet | [Empty](#empty) |
| still reading | [Loading](#loading) |
| could not be read | [Not read](#not-read) |

## List

| Region | Place | Why |
| --- | --- | --- |
| title and "Thêm khách hàng" | `frame` | the one primary of the page |
| search, filter and table | `open` | finding and comparing is the whole job; rows are never folded |
| no match after a filter | the table's own line | the data is there, so no picture: one line and "Xoá bộ lọc" |

<!-- example:list -->
```tsx
import { useState } from 'react';
import { Button, DataTable, EmptyNotice, Page, PageToolbar, SearchField, Section, Select } from '@starci/grammar/core';

const noop = (): void => undefined;

const customers = [
  { id: 'lan', name: 'Lan Nguyễn', status: 'Chờ trả lời', last: 'Hỏi giá gói da, 10:12' },
  { id: 'minh', name: 'Minh Trần', status: 'Đã hẹn', last: 'Hẹn 14:00 mai' },
];
export const ListPage = () => {
  const [query, setQuery] = useState('');
  const [owner, setOwner] = useState('all');
  const rows = customers.filter((row) => row.name.toLowerCase().includes(query.toLowerCase()));
  return (
    <Page header={{ title: 'Khách hàng', actions: <Button variant="primary" onPress={noop}>Thêm khách hàng</Button> }}>
      <Section ariaLabel="Danh sách khách hàng">
        <PageToolbar
          label="Tìm và lọc khách hàng"
          search={<SearchField label="Tìm khách hàng" isLabelHidden placeholder="Tên, số điện thoại" value={query} onValueChange={setQuery} />}
          filters={<Select label="Phụ trách" isLabelHidden prefix="Phụ trách:" appearance="compact" value={owner} onValueChange={(next) => { setOwner(next ?? 'all'); }} options={[{ id: 'all', label: 'Mọi người' }, { id: 'me', label: 'Tôi' }]} />}
        />
        <DataTable
          label="Khách hàng"
          columns={[{ id: 'name', label: 'Khách', isRowHeader: true }, { id: 'status', label: 'Trạng thái' }, { id: 'last', label: 'Gần nhất', priority: 'low' }]}
          rows={rows.map((row) => ({ ...row, href: `/customers/${row.id}` }))}
          renderCell={(row, column) => (column === 'name' ? row.name : column === 'status' ? row.status : row.last)}
          emptyContent={<EmptyNotice mark="none" message="Không có khách nào khớp." actionLabel="Xoá bộ lọc" actionVariant="border" onAction={() => { setQuery(''); }} />}
        />
      </Section>
    </Page>
  );
};
```

## Detail

| Region | Place | Why |
| --- | --- | --- |
| the quote waiting for a decision | `open`, `urgent` | it waits on the reader: first on the page, with the page's one primary |
| next step, owner, customer | `setting` | read on every visit, changed now and then; the row says the value |
| interest, history | `accordion` | support for this lead; the closed row already answers |
| the customer's whole file | `page` | it has its own life |

<!-- example:detail -->
```tsx
import { Accordion, Badge, Page, Section, Text } from '@starci/grammar/core';

const noop = (): void => undefined;

export const DetailPage = () => (
  <Page measure="reading" header={{ breadcrumbs: { label: 'Đường dẫn', items: [{ id: 'leads', label: 'Lead', href: '/leads' }, { id: 'lan', label: 'Lan Nguyễn' }] }, title: 'Lan Nguyễn', status: <Badge tone="neutral">Đang tư vấn</Badge> }}>
    <Section
      kind="list"
      layout="settings"
      title="Chờ bạn"
      headingLevel={2}
      items={[{ id: 'quote', title: 'Báo giá gói chăm sóc da, 4.200.000 đ', description: 'Agent Tư vấn soạn lúc 10:12, sẽ gửi cho Lan qua Zalo', action: { label: 'Duyệt và gửi', variant: 'primary', press: noop } }]}
      empty={null}
    />
    <Section
      kind="list"
      layout="settings"
      title="Lead"
      headingLevel={2}
      empty={null}
      items={[
        { id: 'next', title: 'Việc tiếp theo', description: 'Gọi lại, hạn 17:00 hôm nay', action: { label: 'Đổi', press: noop } },
        { id: 'owner', title: 'Phụ trách', description: 'Khánh Linh', action: { label: 'Đổi', press: noop } },
        { id: 'customer', title: 'Khách hàng', description: '3 lần mua, 12.400.000 đ', action: { label: 'Mở hồ sơ', href: '/customers/lan' } },
      ]}
    />
    <Accordion
      label="Chi tiết của lead"
      items={[
        { id: 'interest', title: 'Quan tâm', summary: 'Gói da, sau sinh', content: <Text>Hỏi giá gói 10 buổi, lo về da nhạy cảm sau sinh.</Text> },
        { id: 'history', title: 'Lịch sử', summary: '5 mốc, mới nhất 10:12', content: <Text>10:12 Agent soạn báo giá.</Text> },
      ]}
    />
  </Page>
);
```

## Settings

| Region | Place | Why |
| --- | --- | --- |
| name, time zone | `setting` | values with "Đổi"; no field stands open |
| the name's editor | `dialog` | one field, one save, whose button names what it saves |
| members | `page` | a list with its own actions |

<!-- example:settings -->
```tsx
import { useState } from 'react';
import { Button, Dialog, Input, Page, Section } from '@starci/grammar/core';

const noop = (): void => undefined;

export const SettingsPage = () => {
  const [name, setName] = useState('Hoa Mộc Spa');
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <Page measure="reading" header={{ title: 'Cài đặt chung' }}>
      <Section
        kind="list"
        layout="settings"
        title="Doanh nghiệp"
        headingLevel={2}
        empty={null}
        items={[
          { id: 'name', title: 'Tên', description: name, action: { label: 'Đổi', press: () => { setDraft(name); } } },
          { id: 'zone', title: 'Múi giờ', description: 'TP. Hồ Chí Minh (GMT+7)', action: { label: 'Đổi', press: noop } },
          { id: 'members', title: 'Thành viên', description: '4 người', action: { label: 'Mở', href: '/settings/members' } },
        ]}
      />
      <Dialog
        isOpen={draft !== null}
        onOpenChange={(isOpen) => { if (!isOpen) setDraft(null); }}
        title="Đổi tên doanh nghiệp"
        closeLabel="Đóng"
        footer={<><Button onPress={() => { setDraft(null); }}>Huỷ</Button><Button variant="primary" onPress={() => { setName(draft ?? name); setDraft(null); }}>Lưu tên</Button></>}
      >
        <Input id="workspace-name" name="name" label="Tên" value={draft ?? ''} onValueChange={setDraft} />
      </Dialog>
    </Page>
  );
};
```

## Something broken

| Region | Place | Why |
| --- | --- | --- |
| what broke, everything it costs, the way out | `open`, `urgent` | every consequence stands in the alert; one left in a closed row is a consequence nobody reads |
| what uses it, who connected it | `setting` | read when deciding, changed rarely |
| rights, check log | `accordion` | support; the row says "đủ" or "lỗi 09:40" |

<!-- example:broken -->
```tsx
import { Accordion, Alert, Badge, DescriptionList, Page, Section, Text } from '@starci/grammar/core';

const noop = (): void => undefined;

export const BrokenPage = () => (
  <Page measure="reading" header={{ breadcrumbs: { label: 'Đường dẫn', items: [{ id: 'all', label: 'Kết nối', href: '/providers' }, { id: 'one', label: 'Zalo Hoa Mộc Spa' }] }, title: 'Zalo Hoa Mộc Spa', status: <Badge isDot tone="danger">Mất kết nối</Badge> }}>
    <Alert
      tone="negative"
      title="Zalo ngắt kết nối từ 09:40"
      description="3 tin nhắn của khách chưa được trả lời. Nhắc lịch hẹn 08:00 mai có thể trễ, 7 khách."
      action={{ label: 'Kết nối lại', onAction: noop }}
    />
    <DescriptionList
      items={[
        { id: 'owner', term: 'Người kết nối', description: 'Khánh Linh' },
        { id: 'since', term: 'Kết nối từ', description: '12/11/2026' },
      ]}
    />
    <Section
      kind="list"
      layout="settings"
      title="Kết nối"
      headingLevel={2}
      empty={null}
      items={[
        { id: 'use', title: 'Đang dùng cho', description: 'Trả lời khách, Nhắc lịch hẹn', action: { label: 'Đổi', press: noop } },
      ]}
    />
    <Accordion
      label="Chi tiết của kết nối"
      items={[
        { id: 'rights', title: 'Quyền đã cấp', summary: '4 quyền, đủ', content: <Text>Đọc tin, gửi tin, đọc hồ sơ, gửi mẫu tin.</Text> },
        { id: 'log', title: 'Lần kiểm tra', summary: '12 lần, lần cuối lỗi 09:40', content: <Text>09:40 Zalo từ chối phiên đăng nhập.</Text> },
      ]}
    />
  </Page>
);
```

## Form

`screen.yaml` records `form: <reason>`: filling in is this page's job, so its fields stand open.

| Region | Place | Why |
| --- | --- | --- |
| the fields and their one submit | `open` | the task itself; a required field is never folded |

<!-- example:form -->
```tsx
import { Button, Form, Input, Page, Stack, Textarea } from '@starci/grammar/core';

const noop = (): void => undefined;

export const FormPage = () => (
  <Page measure="narrow" header={{ breadcrumbs: { label: 'Đường dẫn', items: [{ id: 'all', label: 'Khách hàng', href: '/customers' }, { id: 'new', label: 'Thêm' }] }, title: 'Thêm khách hàng' }}>
    <Form label="Khách hàng mới" onSubmit={noop}>
      <Stack gap="row">
        <Input id="full-name" name="fullName" label="Họ và tên" isRequired />
        <Input id="phone" name="phone" kind="tel" label="Số điện thoại" isRequired />
        <Textarea id="note" name="note" label="Ghi chú" />
        <Button type="submit" variant="primary">Thêm khách hàng</Button>
      </Stack>
    </Form>
  </Page>
);
```

## Empty

| Region | Place | Why |
| --- | --- | --- |
| nothing yet | `open` | the whole page is empty: the subject's own icon on the page's ground, no card, no illustration, one way to start ([empty-state.md](../../ui/components/empty-state.md)) |

<!-- example:empty -->
```tsx
import { IconUser } from '@tabler/icons-react';
import { EmptyNotice, Page } from '@starci/grammar/core';

const noop = (): void => undefined;

export const EmptyPage = () => (
  <Page header={{ title: 'Lead' }}>
    <EmptyNotice
      scope="page"
      media={{ icon: IconUser }}
      message="Chưa có lead nào"
      description="Khách nhắn tin hoặc gửi form thì NIVO ghi thành một lead ở đây."
      actionLabel="Kết nối Zalo"
      onAction={noop}
    />
  </Page>
);
```

## Loading

The skeleton is the page itself with its values missing ([loading.md](../../ui/loading.md)): one tree, a placeholder of the same shape, and `isLoading` on each region. Titles stay, values become bones, nothing jumps when
the data lands.

<!-- example:loading -->
```tsx
import { DescriptionList, Page, Section } from '@starci/grammar/core';

const noop = (): void => undefined;

interface Limits { readonly runs: string; readonly owner: string; readonly since: string }
/** The same shape as the data. Its words are never read: they only give each line a length. */
const placeholder: Limits = { runs: '200 bước, 40 lần gọi AI', owner: 'Khánh Linh', since: '12/11/2026' };

/** One tree for both moments: the caller passes the data, or the placeholder and `isLoading`. Titles and button words stay real, values become bones. */
const LimitsPage = ({ limits, isLoading }: { readonly limits: Limits; readonly isLoading: boolean }) => (
  <Page measure="reading" header={{ title: 'Cài đặt luồng việc' }}>
    <Section ariaLabel="Thông tin" isLoading={isLoading}>
      <DescriptionList items={[{ id: 'since', term: 'Tạo ngày', description: limits.since }]} />
    </Section>
    <Section
      kind="list"
      layout="settings"
      title="Đổi được ở đây"
      headingLevel={2}
      isLoading={isLoading}
      empty={null}
      items={[
        { id: 'runs', title: 'Giới hạn mỗi lượt', description: limits.runs, action: { label: 'Đổi', press: noop } },
        { id: 'owner', title: 'Người phụ trách', description: limits.owner, action: { label: 'Đổi', press: noop } },
      ]}
    />
  </Page>
);
export const LoadingPage = () => <LimitsPage limits={placeholder} isLoading />;
export const LoadedPage = () => <LimitsPage limits={placeholder} isLoading={false} />;
```

## Not read

| Region | Place | Why |
| --- | --- | --- |
| the whole page | `open` | the title stays, one notice in the middle with "Thử lại" ([a read that failed](../../ui/components/empty-state.md#a-read-that-failed)) |
| one value | `setting` | its row says "Chưa tải được" and holds the retry; no banner |
| one region | `open` | the notice stands inside the region, under its title |

An `Alert` is for a thing that broke, not for a read that failed: see [Something broken](#something-broken).

<!-- example:failed -->
```tsx
import { Button, EmptyNotice, Page, Section } from '@starci/grammar/core';

const noop = (): void => undefined;
const crumbs = { label: 'Đường dẫn', items: [{ id: 'all', label: 'Luồng việc', href: '/workflows' }, { id: 'one', label: 'Nhắc lịch hẹn' }] };

/** The whole page could not be read: the title stays, the middle says it once. */
export const FailedPage = () => (
  <Page measure="reading" header={{ breadcrumbs: crumbs, title: 'Nhắc lịch hẹn' }}>
    <EmptyNotice scope="page" isError message="Chưa tải được luồng việc" description="Kiểm tra mạng rồi thử lại." actionLabel="Thử lại" onAction={noop} />
  </Page>
);

/** One value and one region could not be read: each fails in its own place, the rest works. */
export const FailedPartPage = () => (
  <Page measure="reading" header={{ breadcrumbs: crumbs, title: 'Nhắc lịch hẹn' }}>
    <Section
      kind="list"
      layout="settings"
      title="Đổi được ở đây"
      headingLevel={2}
      empty={null}
      items={[
        { id: 'runs', title: 'Giới hạn mỗi lượt', description: 'Chưa tải được', control: <Button onPress={noop}>Thử lại</Button> },
        { id: 'owner', title: 'Người phụ trách', description: 'Khánh Linh', action: { label: 'Đổi', press: noop } },
      ]}
    />
    <Section title="Lịch sử" headingLevel={2}>
      <EmptyNotice isError message="Chưa tải được lịch sử" actionLabel="Thử lại" onAction={noop} />
    </Section>
  </Page>
);
```
