import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState, type ReactNode, type SVGProps } from 'react';
import * as G from '../common/index.js';
import { noop } from './fixtures.js';

/**
 * FORMS THAT FIT BY THEMSELVES: a schema's lists, text areas, suggestions and failed saves, and the choices beside them, with long words, so each is read at 390 and at 1440 in both
 * families and both modes. The sample is a short film about a bakery; every word is the app's.
 */
const meta: Meta = { title: 'Reviews/Forms fit', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

const WhitePane = ({ children, width = 820 }: { readonly children: ReactNode; readonly width?: number }) => (
  <div style={{ maxWidth: width }}><G.SurfaceCard ariaLabel="Trong một khung trắng">{children}</G.SurfaceCard></div>
);

const words: G.SchemaFormLabels = {
  edited: 'Bạn đã sửa',
  writing: 'Trợ lý đang viết',
  missing: 'Còn thiếu',
  proposes: 'Trợ lý gợi ý',
  accept: 'Dùng gợi ý',
  reject: 'Giữ bản của bạn',
  remove: (item) => `Bỏ ${item}`,
  moveUp: (item) => `Đưa ${item} lên`,
  moveDown: (item) => `Đưa ${item} xuống`,
  atMost: (max) => `Nhiều nhất ${String(max)}`,
  uploadPrompt: 'Thả ảnh vào đây hoặc chọn từ máy',
  empty: 'Chưa có',
};

const film: G.SchemaFormField = {
  type: 'object',
  required: ['hook', 'scenes', 'call'],
  properties: {
    hook: { type: 'string', format: 'textarea', title: 'Câu mở đầu' },
    scenes: {
      type: 'array',
      title: 'Các cảnh',
      itemLabel: 'Cảnh',
      addLabel: 'Thêm cảnh',
      items: {
        type: 'object',
        required: ['text', 'seconds'],
        properties: { text: { type: 'string', format: 'textarea', title: 'Lời và hình' }, seconds: { type: 'integer', title: 'Số giây', minimum: 1 } },
      },
    },
    call: { type: 'string', format: 'textarea', title: 'Lời kêu gọi' },
  },
};

const filled: G.SchemaFormValue = {
  hook: 'Bốn giờ sáng, cả phố còn ngủ mà lò bánh đã đỏ lửa?',
  scenes: [
    { text: 'Cận cảnh đồng hồ chỉ bốn giờ sáng, người thợ bật đèn, xắn tay áo. Lời: Bột phải nghỉ đủ mười hai tiếng, không vội được.', seconds: 4 },
    { text: 'Hai bàn tay nhào bột trên mặt bàn gỗ, bột bay lên trong nắng đầu ngày. Lời: Nhào đến khi khối bột nghiêng theo tay mình.', seconds: 5 },
    { text: 'Khay bánh vào lò, vỏ bánh phồng lên. Không nhạc, chỉ có tiếng lách tách.', seconds: 6 },
    { text: 'Bẻ đôi ổ bánh còn nóng, hơi nước bay ra.', seconds: 7 },
    { text: 'Khách đầu tiên đẩy cửa bước vào. Chữ trên hình: Mở cửa từ sáu giờ.', seconds: 5 },
    { text: 'Biển hiệu sáng đèn, phố đã đông người.', seconds: 3 },
  ],
  call: 'Ghé lò trước bảy giờ để lấy mẻ đầu tiên nhé.',
};

const total: Readonly<Record<string, G.SchemaFormMeter>> = { scenes: { valueKey: 'seconds', reading: (sum) => `Tổng ${String(sum)} giây` } };

const Film = ({ schema = film, initial = filled, ...rest }: { readonly schema?: G.SchemaFormField; readonly initial?: G.SchemaFormValue } & Partial<Omit<G.SchemaFormProps, 'schema' | 'value' | 'onChange' | 'label' | 'labels'>>) => {
  const [value, setValue] = useState(initial);
  return <G.SchemaForm label="Kịch bản phim ngắn" schema={schema} value={value} onChange={setValue} labels={words} meters={total} {...rest} />;
};

/** Six scenes of one text and one number: a line each, the names once above them, the total under the numbers, no arrows since the app has no use for the order. */
export const ListOneLine: Story = { render: () => <WhitePane><Film /></WhitePane> };

const reorderable: G.SchemaFormField = { ...film, properties: { ...film.properties, scenes: { ...film.properties?.scenes, isReorderable: true, maxItems: 8 } } };

/** The app says the order is the person's: the arrows stand beside the remove button. */
export const ListReorder: Story = { render: () => <WhitePane><Film schema={reorderable} initial={{ ...filled, scenes: (filled.scenes as readonly unknown[]).slice(0, 3) }} meters={{ scenes: { valueKey: 'seconds', max: 15, name: 'Thời lượng', reading: (sum, max) => `${String(sum)} trên ${String(max)} giây` } }} /></WhitePane> };

/** What a line has to say beside its values: a value that is missing, a line the person wrote, one being written, a suggestion for one text. */
export const ListStates: Story = {
  render: () => (
    <WhitePane>
      <Film
        initial={{ ...filled, scenes: [{ text: 'Cận cảnh đồng hồ chỉ bốn giờ sáng.', seconds: 4 }, { text: '' }, { text: 'Khay bánh vào lò, vỏ bánh phồng lên.', seconds: 6 }, { text: 'Bẻ đôi ổ bánh còn nóng.', seconds: 7 }] }}
        marks={{ 'scenes.0': 'edited', 'scenes.2.text': 'writing' }}
        proposals={{ 'scenes.3.text': 'Bẻ đôi ổ bánh còn nóng, hơi nước bay ra, vụn bánh rơi trên mặt bàn gỗ.' }}
        unsaved={{ 'scenes.2.seconds': { reason: 'Số giây phải nhỏ hơn 60.', retry: { label: 'Lưu lại', onPress: noop }, discard: { label: 'Bỏ phần chưa lưu', onPress: noop } } }}
      />
    </WhitePane>
  ),
};

const plainList: G.SchemaFormField = {
  type: 'object',
  properties: {
    points: { type: 'array', title: 'Ý chính', itemLabel: 'Ý', addLabel: 'Thêm ý', items: { type: 'string' } },
    people: {
      type: 'array', title: 'Người trong phim', itemLabel: 'Người', addLabel: 'Thêm người',
      items: { type: 'object', properties: { name: { type: 'string', title: 'Họ tên' }, part: { type: 'string', title: 'Vai trong phim' }, paid: { type: 'boolean', title: 'Đã nhận thù lao' } } },
    },
  },
};

/** The other lists: one text each, and items with more to fill than one line holds. */
export const ListOther: Story = {
  render: () => <WhitePane><Film schema={plainList} meters={{}} initial={{ points: ['Bột nghỉ mười hai tiếng', 'Lò gạch đốt củi, giữ nhiệt suốt buổi sáng và cho vỏ bánh giòn mỏng'], people: [{ name: 'Nguyễn Hoàng Bảo Trân', part: 'Thợ cả của lò', paid: true }, { name: 'Lý Minh Khôi', part: 'Khách quen', paid: false }] }} /></WhitePane>,
};

/** Only read: a number, the words, then the figure with its unit, or with its name when it has none. */
export const ListReadOnly: Story = {
  render: () => {
    const scenes = film.properties?.scenes as G.SchemaFormField;
    const withUnit: G.SchemaFormField = { ...film, properties: { ...film.properties, scenes: { ...scenes, items: { ...scenes.items, properties: { ...scenes.items?.properties, seconds: { type: 'integer', title: 'Số giây', unit: 'giây' } } } } } };
    return (
      <WhitePane>
        <G.Stack gap="region">
          <Film schema={withUnit} readOnly />
          <Film readOnly layout="kv" initial={{ ...filled, scenes: (filled.scenes as readonly unknown[]).slice(0, 3) }} />
          <Film schema={plainList} readOnly meters={{}} initial={{ points: ['Bột nghỉ mười hai tiếng', 'Lò gạch đốt củi'], people: [{ name: 'Nguyễn Hoàng Bảo Trân', part: 'Thợ cả của lò', paid: true }, { name: 'Lý Minh Khôi', part: 'Khách quen', paid: false }] }} />
        </G.Stack>
      </WhitePane>
    );
  },
};

/** A text area is as tall as its words: one line when it is empty or short, all of them when they are many; `rows` keeps a floor. */
export const WordsHeight: Story = {
  render: () => (
    <WhitePane>
      <G.Stack gap="section">
        <G.Textarea label="Trống" placeholder="Viết vài lời cho người đọc" />
        <G.Textarea label="Một dòng" defaultValue="Bốn giờ sáng, lò bánh đã đỏ lửa." />
        <G.Textarea label="Nhiều đoạn" defaultValue={'Cuối năm ai cũng vội. Lò bánh vẫn để bột nghỉ đủ mười hai tiếng, vì vỏ bánh chỉ giòn khi men đã làm xong việc của nó.\n\nMẻ đầu ra lò lúc sáu giờ, mẻ thứ hai lúc chín giờ.\nNghỉ ngày thứ hai đầu tháng.'} />
        <G.Textarea label="Chỗ viết ít nhất bốn dòng" rows={4} defaultValue="Ngắn thôi." description="Người đọc thấy phần này đầu tiên." />
        <G.Textarea label="Đang tải" isLoading />
      </G.Stack>
    </WhitePane>
  ),
};

/** A suggestion for a field: the new words in ink, the two decisions beside them where there is room, the one that changes something last. */
export const Suggestions: Story = {
  render: () => (
    <WhitePane>
      <Film
        schema={{ type: 'object', properties: { hook: film.properties?.hook as G.SchemaFormField, call: film.properties?.call as G.SchemaFormField } }}
        marks={{ hook: 'edited' }}
        proposals={{
          hook: 'Mùi bánh mới có đánh thức được bạn không?',
          call: 'Ghé lò trước bảy giờ để lấy mẻ đầu tiên, hoặc nhắn trước một ngày để lò giữ phần cho cả nhà; bánh giữ đến chín giờ, sau đó lò nhường cho người đang đợi ở quầy.',
        }}
      />
    </WhitePane>
  ),
};

const needs: G.SchemaFormField = {
  type: 'object',
  properties: {
    title: { type: 'string', title: 'Tiêu đề' },
    pictures: { type: 'array', title: 'Ảnh của bài', maxItems: 4, items: { type: 'string', format: 'image' } },
    promote: { type: 'boolean', title: 'Đẩy bài này', description: 'Bài hiện với người chưa theo dõi.' },
    topics: { type: 'array', title: 'Chủ đề trợ lý tìm thấy', readOnly: true, items: { type: 'string' } },
    source: { type: 'string', title: 'Lấy từ', readOnly: true },
  },
};

const failure = (reason: string): G.SchemaFormUnsaved => ({ reason, retry: { label: 'Lưu lại', onPress: noop }, discard: { label: 'Bỏ phần chưa lưu', onPress: noop } });

const Tile = ({ name }: { readonly name: string }) => <div style={{ inlineSize: 96, blockSize: 96, display: 'grid', placeItems: 'center', borderRadius: 12, background: 'var(--default)' }}><G.Text role="caption">{name}</G.Text></div>;

/** What a form saved while it is filled needs: words that were not saved with their reason and two ways out, several pictures in one field, and values that are only read, a list of words as chips. */
export const NotSaved: Story = {
  render: () => {
    const initial = { title: 'Ba mẻ bánh trong một buổi sáng, mẻ nào cũng hết trước chín giờ', pictures: ['lo-gach.jpg', 'me-dau.jpg'], promote: true, topics: ['Bánh mì', 'Lên men chậm', 'Phố cổ buổi sớm', 'Lò gạch đốt củi', 'Người thợ'], source: 'Cuộc trò chuyện sáng thứ bảy' };
    return (
      <WhitePane>
        <G.Stack gap="region">
          <Film
            schema={needs}
            meters={{}}
            initial={initial}
            unsaved={{ title: failure('Có người vừa sửa ô này trên máy khác. Chữ bạn gõ vẫn còn ở đây.'), promote: failure('Mất mạng khi đang lưu.') }}
            upload={(slot) => (
              <G.Stack gap="inline">
                <G.Text role="label.item">{slot.title}</G.Text>
                <G.Cluster gap="inline">{(slot.isMany ? (slot.value as readonly string[] | undefined) ?? [] : []).map((name) => <Tile key={name} name={name} />)}</G.Cluster>
              </G.Stack>
            )}
          />
          <Film schema={{ type: 'object', properties: { pictures: needs.properties?.pictures as G.SchemaFormField } }} meters={{}} initial={{}} />
        </G.Stack>
      </WhitePane>
    );
  },
};

/** Leaving a field, and a removal the app asks about first: the words under the form say what the form told the app. */
export const LeaveAndRemove: Story = {
  render: () => {
    const Asked = () => {
      const [value, setValue] = useState<G.SchemaFormValue>({ ...filled, scenes: (filled.scenes as readonly unknown[]).slice(0, 3) });
      const [asked, setAsked] = useState<string | null>(null);
      const [left, setLeft] = useState('');
      return (
        <G.Stack gap="section">
          <G.SchemaForm label="Kịch bản phim ngắn" schema={film} value={value} onChange={setValue} labels={words} meters={total} onLeave={setLeft} onRemove={setAsked} />
          <output data-left={left}>{left === '' ? 'Chưa rời ô nào' : `Vừa rời ${left}`}</output>
          {asked === null ? null : <G.Cluster gap="inline"><G.Text>{`Bỏ ${asked}?`}</G.Text><G.Button onPress={() => setAsked(null)}>Giữ lại</G.Button><G.Button variant="danger" onPress={() => { setValue(G.withoutItemAt(value, asked) as G.SchemaFormValue); setAsked(null); }}>Bỏ cảnh</G.Button></G.Cluster>}
        </G.Stack>
      );
    };
    return <WhitePane><Asked /></WhitePane>;
  },
};

const WAYS: readonly G.RadioOption[] = [
  { value: 'all', label: 'Cả nhóm cùng xem', description: 'Ai trong nhóm cũng mở và góp ý được.' },
  { value: 'some', label: 'Chỉ người được chọn', description: 'Bạn chọn từng người, người khác không thấy phim này trong danh sách.' },
];

/** Choices with a sentence each take the whole width of the box they stand in: a page, a white pane, a dialog. */
export const ChoiceWidth: Story = {
  render: () => (
    <G.Stack gap="section">
      <WhitePane width={640}><G.RadioGroup label="Ai được xem" options={WAYS} defaultValue="all" /></WhitePane>
      <WhitePane width={640}><G.Cluster gap="row"><G.RadioGroup label="Ai được xem" options={WAYS} defaultValue="all" /></G.Cluster></WhitePane>
      <WhitePane width={640}><G.Stack gap="row"><G.RadioGroup label="Ai được xem" options={WAYS} defaultValue="all" /></G.Stack></WhitePane>
      <G.Dialog presentation="inline" title="Chia sẻ phim" size="sm"><G.RadioGroup label="Ai được xem" options={WAYS} defaultValue="some" /></G.Dialog>
    </G.Stack>
  ),
};

const PLACES: readonly G.RadioOption[] = [
  { value: 'pho', label: 'Lò bánh phố cổ', description: '12 người, bạn là chủ', avatar: { name: 'Lò Phố', shape: 'rounded', tone: { soft: 'var(--success)', ink: 'var(--success-foreground)' } } },
  { value: 'ben', label: 'Lò bánh bến sông mở cửa cả ngày lễ', description: '4 người, bạn chỉ xem và góp ý, chưa sửa được công thức', avatar: { name: 'Bến Sông', shape: 'rounded', tone: { soft: 'var(--accent)', ink: 'var(--accent-foreground)' } } },
];
const Clock = (props: SVGProps<SVGSVGElement>) => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} aria-hidden="true" {...props}><path strokeLinecap="round" strokeLinejoin="round" d="M12 6v6h4.5m4.5 0a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" /></svg>;
const MIXED: readonly G.RadioOption[] = [
  { value: 'claude', label: 'Claude', description: 'Viết lời cho từng cảnh.', logo: 'claude' },
  { value: 'later', label: 'Để sau', description: 'Nhắc lại vào sáng mai.', icon: Clock },
];

/** The mark of what is chosen stands before both lines, as in a list row; an option of one line keeps its small one. */
export const ChoiceInPane: Story = {
  render: () => (
    <G.PaneGrid label="Chia sẻ phim" areas={['main']} columns={['fill']}><G.Pane area="main" label="Cách chia sẻ"><G.PaneSection gap="section"><G.RadioGroup label="Ai được xem" options={WAYS} defaultValue="all" /></G.PaneSection></G.Pane></G.PaneGrid>
  ),
};
export const ChoiceInDialog: Story = {
  render: () => <G.Dialog isOpen onOpenChange={() => undefined} title="Chia sẻ phim" closeLabel="Đóng"><G.RadioGroup label="Ai được xem" options={WAYS} defaultValue="some" /></G.Dialog>,
};
export const ChoiceMark: Story = {
  render: () => (
    <WhitePane width={640}>
      <G.Stack gap="section">
        <G.RadioGroup label="Đưa phim sang" options={PLACES} defaultValue="pho" />
        <G.RadioGroup label="Ai viết lời" options={MIXED} defaultValue="claude" />
        <G.RadioGroup label="Nơi làm" options={PLACES.map(({ value, label, avatar }) => ({ value, label, avatar }) as G.RadioOption)} defaultValue="ben" />
      </G.Stack>
    </WhitePane>
  ),
};

const DAYS = [{ value: 'a', label: 'Mỗi sáng' }, { value: 'b', label: 'Mỗi thứ hai' }, { value: 'c', label: 'Khi có người trả lời bình luận của bạn trong bài đăng mới nhất' }] as const;
const DAYS_LONG = [{ value: 'a', label: 'Thư mỗi sáng', description: 'Gửi lúc bảy giờ, trước khi lò mở cửa.' }, { value: 'b', label: 'Tin nhắn khi có đơn', description: 'Ngay khi khách đặt, kể cả ngày nghỉ.' }, { value: 'c', label: 'Không nhắc' }] as const;

/** Options to tick: 8 under the group's name, one step from option to option, a sentence close under its own option at every width. */
export const Checkboxes: Story = {
  render: () => (
    <WhitePane width={640}>
      <G.Stack gap="section">
        <G.CheckboxGroup label="Nhắc tôi" options={DAYS} defaultValue={['a']} />
        <G.CheckboxGroup label="Cách nhắc" options={DAYS_LONG} defaultValue={['b']} />
        <G.CheckboxGroup label="Cách nhắc" description="Chọn bao nhiêu cũng được." options={DAYS_LONG} defaultValue={['b']} />
        <G.CheckboxGroup label="Nằm ngang" orientation="horizontal" options={[{ value: 'x', label: 'Sáng' }, { value: 'y', label: 'Chiều' }]} />
        <G.RadioGroup appearance="plain" label="Một trong các ngày" options={DAYS} defaultValue="a" />
        <G.Checkbox label="Tôi đã đọc" description="Bấm để mở phần tiếp theo." />
      </G.Stack>
    </WhitePane>
  ),
};

/** A button that leads somewhere is as tall as one that acts, in every look. */
export const ButtonHeights: Story = {
  render: () => (
    <G.Stack gap="row">
      {(['border', 'primary', 'danger', 'link'] as const).map((variant) => (
        <G.Cluster key={variant} gap="inline">
          <G.Button variant={variant} onPress={noop}>Nút bấm</G.Button>
          <G.Button variant={variant} href="#x">Nút dẫn đi</G.Button>
        </G.Cluster>
      ))}
      <G.Cluster gap="inline"><G.Button width="wrap" onPress={noop}>Bấm để xem hết</G.Button><G.Button width="wrap" href="#x">Đi tới trang đó</G.Button></G.Cluster>
      <G.Cluster gap="inline"><G.Button variant="primary" size="lg" onPress={noop}>Bắt đầu</G.Button><G.Button variant="primary" size="lg" href="#x">Bắt đầu</G.Button></G.Cluster>
      <G.Button width="fill" onPress={noop}>Bấm cả chiều ngang</G.Button>
      <G.Button width="fill" href="#x">Đi cả chiều ngang</G.Button>
      <WhitePane><G.Cluster gap="inline"><G.Button onPress={noop}>Trong ô trắng</G.Button><G.Button href="#x">Trong ô trắng</G.Button></G.Cluster></WhitePane>
    </G.Stack>
  ),
};

const PLAIN_ROWS: readonly G.RadioOption[] = [{ value: 'wash', label: 'Gội đầu' }, { value: 'neck', label: 'Cổ vai gáy 60 phút' }, { value: 'full', label: 'Toàn thân' }];
/** Rows without a sentence fill the box they stand in, so the marks and the pressed ground stand in one line. */
export const RowsWidth: Story = {
  render: () => (
    <G.Stack gap="section">
      <WhitePane width={480}><G.Stack gap="section"><G.RadioGroup label="Món quà" appearance="rows" options={PLAIN_ROWS} defaultValue="neck" /></G.Stack></WhitePane>
      <WhitePane width={480}><G.Cluster gap="row"><G.RadioGroup label="Món quà" appearance="rows" options={PLAIN_ROWS} defaultValue="neck" /></G.Cluster></WhitePane>
      <G.PaneGrid label="Quà" areas={['main']} columns={['fill']}><G.Pane area="main" label="Quà"><G.PaneSection gap="row"><G.RadioGroup label="Món quà" appearance="rows" options={PLAIN_ROWS} defaultValue="neck" /></G.PaneSection></G.Pane></G.PaneGrid>
    </G.Stack>
  ),
};

const Menu = ({ children }: { readonly children: string }) => <G.Button>{children}</G.Button>;
const Finder = () => <G.SearchField label="Tìm khách" isLabelHidden placeholder="Tên, số, email" />;
/** A search beside menus keeps a width one can type in, and takes what is left up to 20rem. */
export const SearchInRow: Story = {
  render: () => (
    <G.Stack gap="section">
      <WhitePane width={900}><G.Cluster gap="inline" align="center" wrap={false}><Finder /><Menu>Mọi nhãn</Menu><Menu>Mọi kênh</Menu></G.Cluster></WhitePane>
      <WhitePane width={900}><G.Cluster gap="inline" align="center" justify="between" wrap={false}><G.Text isStrong>Khách mới</G.Text><G.Cluster gap="inline" align="center" wrap={false}><Finder /><Menu>Dịch vụ</Menu><Menu>Mọi nguồn</Menu></G.Cluster></G.Cluster></WhitePane>
      <WhitePane width={900}><G.Cluster gap="inline"><Finder /><Menu>Mọi nhãn</Menu></G.Cluster></WhitePane>
      <WhitePane width={420}><G.Cluster gap="inline" align="center"><Finder /><Menu>Mọi nhãn</Menu><Menu>Mọi kênh</Menu></G.Cluster></WhitePane>
      <WhitePane width={320}><G.Cluster gap="inline" align="center" wrap={false}><Finder /><Menu>Mọi nhãn</Menu><Menu>Mọi kênh</Menu></G.Cluster></WhitePane>
      <WhitePane width={900}><Finder /></WhitePane>
      <WhitePane width={900}><G.Cluster gap="inline" align="center"><G.SearchField measure="toolbar" label="Tìm khách" isLabelHidden placeholder="Tên, số, email" /><Menu>Mọi nhãn</Menu></G.Cluster></WhitePane>
      <WhitePane width={900}><G.Cluster gap="inline" align="center"><G.SearchField measure="compact" label="Tìm khách" isLabelHidden placeholder="Tên, số, email" /><Menu>Mọi nhãn</Menu></G.Cluster></WhitePane>
      <WhitePane width={900}><G.Cluster gap="inline" align="center"><G.SearchField label="Tìm khách" isLabelHidden isLoading /><Menu>Mọi nhãn</Menu></G.Cluster></WhitePane>
    </G.Stack>
  ),
};

const press = () => undefined;
const facts: G.DescriptionListProps['items'] = [
  { id: 'phone', term: 'Điện thoại', description: '0901 234 567' },
  { id: 'mail', term: 'Email', description: <G.Button variant="link" onPress={press}>Thêm</G.Button> },
  { id: 'site', term: 'Trang', description: <G.Link href="#site">Lò bánh phố cổ</G.Link> },
  { id: 'tag', term: 'Nhãn', description: <G.TextAction onPress={press}>Đổi nhãn</G.TextAction> },
  { id: 'since', term: 'Khách từ', description: '28/12/2026' },
];
/** A link or a quiet act among words is as tall as its line, and starts where the words start. */
export const ActAmongWords: Story = {
  render: () => (
    <G.Stack gap="section">
      <WhitePane width={480}><G.DescriptionList layout="columns" density="compact" items={facts} /></WhitePane>
      <WhitePane width={480}><G.DescriptionList layout="columns" items={facts} /></WhitePane>
      <WhitePane width={480}><G.DescriptionList layout="grid" items={facts} /></WhitePane>
      <WhitePane width={480}>
        <G.Stack gap="row">
          <G.Text>Bột nghỉ mười hai tiếng, xem <G.Link href="#a">cách ủ bột của lò</G.Link> rồi hãy nhào, và đọc thêm <G.Link href="#b" kind="external">bài về men chậm</G.Link> trước khi vào lò.</G.Text>
          <p>Khách hỏi giá thì gửi <G.Link href="#c">bảng giá tháng này</G.Link>, đừng gõ lại từng dòng một trong câu trả lời.</p>
          <ul><li>Xem <G.Link href="#d">giờ mở cửa</G.Link> trước khi hẹn khách đến lò.</li><li>Hẹn khách sau chín giờ sáng.</li></ul>
          <G.Text>Chưa nhận được mã? <G.TextAction onPress={press}>Gửi lại mã</G.TextAction> sau ba mươi giây, hoặc hỏi người đã mời bạn vào lò.</G.Text>
          <G.Link href="#alone">Quên mật khẩu</G.Link>
        </G.Stack>
      </WhitePane>
    </G.Stack>
  ),
};
