import { Button, DataTable, GradedChoice, Grid, Markdown, Page, Section, Stack, TableOfContents } from '../../../common/index.js';
import { LineChart } from '../../../core/ext/recharts/index.js';

const years = [0, 5, 10, 15, 20, 25, 30].map((year) => ({ year, million: Math.round(100 * 1.06 ** year) / 10 }));

const parts = [
  { id: 'story', label: 'Hai chị em, một món tiền' },
  { id: 'why', label: 'Vì sao lại khác nhau' },
  { id: 'numbers', label: 'Ba mươi năm trên giấy' },
  { id: 'check', label: 'Thử tính nhẩm' },
];

const rows = [
  { id: '10', year: '10 năm', simple: '16,0 triệu', compound: '17,9 triệu' },
  { id: '20', year: '20 năm', simple: '22,0 triệu', compound: '32,1 triệu' },
  { id: '30', year: '30 năm', simple: '28,0 triệu', compound: '57,4 triệu' },
];

/** The words of each part, its heading with them: one piece of reading, so the text is 17 everywhere and a heading 22 above it. */
const text = {
  story: `## Hai chị em, một món tiền

Năm 20 tuổi, An và Bình mỗi người được bà cho 10 triệu đồng. Cả hai cùng gửi ngân hàng, lãi 6% một năm. An rút tiền lãi ra tiêu mỗi dịp Tết. Bình thì quên mất cuốn sổ.

Ba mươi năm sau, An vẫn có 10 triệu trong sổ, cộng 18 triệu đã tiêu dần. Bình mở sổ ra và thấy hơn 57 triệu.`,
  why: `## Vì sao lại khác nhau

Năm đầu, Bình được 600.000 đ tiền lãi, đúng bằng An. Nhưng sang năm thứ hai, 600.000 đ ấy cũng được tính lãi. Mỗi năm phần sinh lãi lại lớn thêm một chút, nên đường đi lên cong dần.`,
  numbers: `## Ba mươi năm trên giấy

Mười năm đầu hai người gần như bằng nhau. Phần lớn khoảng cách nằm ở mười năm cuối, vì vậy bắt đầu sớm đáng giá hơn gửi nhiều.`,
  check: `## Thử tính nhẩm

Lấy 72 chia cho lãi suất là ra số năm để tiền tăng gấp đôi. Vậy sổ của Bình thành 20 triệu sau khoảng bao lâu?`,
};

export const LessonPage = () => (
  <Page header={{ breadcrumbs: { label: 'Đường dẫn', items: [{ id: 'course', label: 'Tiền của mình', href: '/courses/money' }, { id: 'lesson', label: 'Bài 4' }] }, title: 'Lãi kép: để tiền tự sinh ra tiền', meta: 'Bài 4 trên 9 · đọc 6 phút' }}>
    <Grid
      kind="main-rail"
      isRailSticky
      collapsedOrder="rail-first"
      railLabel="Trong bài"
      rail={<TableOfContents title="Trong bài" items={parts} offset={64} />}
      primary={(
        <Stack gap="region">
          <Section id="story" ariaLabel="Hai chị em, một món tiền">
            <Markdown kind="article" source={text.story} />
          </Section>
          <Section id="why" ariaLabel="Vì sao lại khác nhau" caption="10 triệu đồng gửi lãi 6% một năm, không rút. Hàng dưới là số năm đã gửi.">
            <Markdown kind="article" source={text.why} />
            <LineChart data={years} xKey="year" yKey="million" tone="accent" height={280} seriesLabel="Trong sổ" ariaLabel="Số tiền trong sổ của Bình theo năm, triệu đồng" emptyLabel="Chưa có số liệu" formatX={(year) => String(year)} formatY={(value) => `${value.toLocaleString('vi')} tr`} />
          </Section>
          <Section id="numbers" ariaLabel="Ba mươi năm trên giấy">
            <Markdown kind="article" source={text.numbers} />
            <DataTable
              label="Tiền của An và Bình theo năm"
              columns={[{ id: 'year', label: 'Sau', isRowHeader: true }, { id: 'simple', label: 'An, rút lãi', isNumeric: true }, { id: 'compound', label: 'Bình, để yên', isNumeric: true }]}
              rows={rows}
              phone="table"
              renderCell={(row, column) => (column === 'year' ? row.year : column === 'simple' ? row.simple : row.compound)}
              emptyContent={null}
            />
          </Section>
          <Section id="check" ariaLabel="Thử tính nhẩm">
            <Markdown kind="article" source={text.check} />
            <GradedChoice
              label="Sổ của Bình thành 20 triệu sau khoảng bao lâu?"
              labels={{ wrong: 'Chưa đúng', correct: 'Đúng' }}
              options={[
                { id: '6', label: '6 năm', isCorrect: false, explanation: '6 là lãi suất. Cần lấy 72 chia cho nó.' },
                { id: '12', label: '12 năm', isCorrect: true, explanation: '72 chia 6 bằng 12. Tính kỹ thì sau 12 năm sổ có 20.122.000 đ.' },
                { id: '17', label: '17 năm', isCorrect: false, explanation: 'Đây là số năm của An: mỗi năm 600.000 đ, phải gần 17 năm mới góp đủ 10 triệu tiền lãi.' },
              ]}
            />
          </Section>
          <Button href="/courses/money/5" endArrow>Bài 5: Lạm phát ăn mất bao nhiêu</Button>
        </Stack>
      )}
    />
  </Page>
);
