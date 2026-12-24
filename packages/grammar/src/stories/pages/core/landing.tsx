import { useState } from 'react';
import { Accordion, Avatar, Button, Cluster, Footer, Grid, Heading, Hero, IdentityLockup, Inset, MessageBubble, Page, ProductFrame, RadioGroup, Section, SiteHeader, Stack, SurfaceCard, Text, Timeline } from '../../../common/index.js';
import { OverviewPage } from './overview.js';

const brand = <IdentityLockup title="Mở Cửa" markShape="rounded" markTone="solid" />;
const patient = <Avatar name="Trần Thu Hà" channel="zalo" isDecorative />;

/** The one thing only this product does, small enough to try on a phone: the free times stand under the message that asks for them. */
const MoveByMessage = () => {
  const [slot, setSlot] = useState('16:30');
  const [isMoved, setMoved] = useState(false);
  return (
    <SurfaceCard ariaLabel="Thử dời lịch cho một khách">
      <Stack gap="section">
        <Cluster gap="row" wrap={false}>
          {patient}
          <Stack gap="identity">
            <Text role="label.item">Trần Thu Hà</Text>
            <Text role="caption" tone="muted">{isMoved ? `Hẹn ${slot} thứ Sáu, trị nám buổi 3` : 'Hẹn 14:00 hôm nay, trị nám buổi 3'}</Text>
          </Stack>
        </Cluster>
        <MessageBubble meta="10:42" body="Em ơi, chiều nay chị họp đột xuất. Chị dời sang thứ Sáu được không, sau 4 giờ là chị rảnh?" />
        {isMoved ? (
          <Stack gap="row">
            <MessageBubble side="outgoing" meta="10:43" body={`Dạ được chị. Em dời chị sang ${slot} thứ Sáu 25/12, vẫn bác sĩ Minh, phòng 2. Chiều thứ Năm em nhắc chị nhé.`} />
            <Button onPress={() => { setMoved(false); }}>Thử lại từ đầu</Button>
          </Stack>
        ) : (
          <Inset label="Bác sĩ Minh còn trống thứ Sáu">
            <Stack gap="row">
              <RadioGroup label="Giờ còn trống" isLabelHidden value={slot} onValueChange={setSlot} options={[{ value: '16:30', label: '16:30' }, { value: '17:15', label: '17:15' }]} />
              <Button width="fill" onPress={() => { setMoved(true); }}>Dời và trả lời chị Hà</Button>
            </Stack>
          </Inset>
        )}
      </Stack>
    </SurfaceCard>
  );
};

export const LandingPage = () => (
  <>
    <SiteHeader
      label="Đầu trang"
      navigationLabel="Điều hướng chính"
      brand={brand}
      entries={[{ id: 'day', label: 'Một ngày', href: '#day' }, { id: 'price', label: 'Giá', href: '#price' }, { id: 'ask', label: 'Hỏi đáp', href: '#ask' }]}
      secondary={{ label: 'Đăng nhập', href: '/sign-in' }}
      primary={{ label: 'Dùng thử 14 ngày', shortLabel: 'Dùng thử', href: '/sign-up' }}
      phoneMenu={{ openLabel: 'Mở menu', closeLabel: 'Đóng menu', title: 'Menu', backLabel: 'Quay lại' }}
    />
    <Page chrome="document">
      <Section sectionRole="content" ariaLabel="Mở đầu">
        <Hero
          title="Khách dời lịch, bấm một lần là xong"
          description="Tin nhắn Zalo và lịch bác sĩ của phòng khám nằm cạnh nhau. Không lật sổ, không gọi lại."
          primaryAction={{ label: 'Dùng thử 14 ngày', href: '/sign-up' }}
          note="Không cần thẻ. Sau đó từ 290.000 đ một tháng."
          media={<MoveByMessage />}
        />
      </Section>
      <Section sectionRole="content" id="day" ariaLabel="Một ngày ở quầy">
        <Grid
          kind="pair"
          relation="narrative-media"
          leading={(
            <Stack gap="section">
              <Heading level={2} scale="title">Một ngày ở phòng khám Mộc An</Heading>
              <Timeline
                label="Một ngày ở quầy"
                items={[
                  { id: 'remind', timeLabel: '16:00 hôm trước', title: '12 khách được nhắc qua Zalo', description: 'Ai chưa trả lời thì sáng mai đứng đầu danh sách cần gọi.' },
                  { id: 'move', timeLabel: '10:42', title: 'Chị Hà dời sang thứ Sáu', description: 'Chỗ 14:00 vừa trống được mời ngay cho người đang chờ.' },
                  { id: 'allergy', timeLabel: '15:30', title: 'Bác sĩ Minh thấy dòng dị ứng trước khi kê thuốc', description: 'Hydroquinone, khách khai từ lần khám đầu.' },
                  { id: 'close', timeLabel: '18:00', title: 'Tiền trong ngày đã cộng xong', description: 'Từng lượt khám đi kèm khoản đã trả, không ai phải ngồi lại.' },
                ]}
              />
            </Stack>
          )}
          trailing={<Cluster gap="row" justify="center"><ProductFrame width={390} height={446} label="Màn hình đầu ngày trên điện thoại"><OverviewPage /></ProductFrame></Cluster>}
        />
      </Section>
      <Section sectionRole="content" id="price" ariaLabel="Giá">
        <Stack gap="section">
          <Heading level={2} scale="title">Trả theo cỡ phòng khám, không theo số khách</Heading>
          <Section
            kind="list"
            ariaLabel="Các gói"
            empty={null}
            items={[
              { id: 'desk', title: 'Một quầy', description: 'Lịch hẹn, hồ sơ khách và tin nhắn cho 2 người dùng', value: '290.000 đ một tháng' },
              { id: 'clinic', title: 'Cả phòng khám', description: 'Thêm báo giá, kho thuốc và nhắc hẹn tự động, 10 người dùng', value: '690.000 đ một tháng' },
              { id: 'branches', title: 'Nhiều chi nhánh', description: 'Thêm báo cáo gộp và chuyển khách giữa các nơi', value: '1.490.000 đ một tháng' },
            ]}
          />
        </Stack>
      </Section>
      <Section sectionRole="content" id="ask" ariaLabel="Hỏi đáp">
        <Stack gap="section">
          <Heading level={2} scale="title">Trước khi thử, mọi người hay hỏi</Heading>
          <Accordion
            kind="faq"
            label="Hỏi đáp"
            defaultExpandedIds={['old']}
            items={[
              { id: 'old', title: 'Sổ hẹn cũ của tôi thì sao?', content: <Text>Bạn gửi ảnh chụp từng trang. Chúng tôi nhập giúp trong một ngày làm việc và gửi lại để bạn dò.</Text> },
              { id: 'net', title: 'Mất mạng giữa buổi thì sao?', content: <Text>Lịch trong ngày vẫn xem được trên máy ở quầy. Những gì bạn ghi thêm sẽ tự lưu khi có mạng lại.</Text> },
              { id: 'leave', title: 'Không dùng nữa có lấy lại dữ liệu được không?', content: <Text>Được. Bạn tải toàn bộ khách, lịch và ảnh về bằng một nút, kể cả sau khi hết hạn 30 ngày.</Text> },
              { id: 'who', title: 'Ai xem được hồ sơ khách?', content: <Text>Chỉ những người bạn mời, và bạn chọn từng người được xem phần nào.</Text> },
            ]}
          />
        </Stack>
      </Section>
      <Section sectionRole="content" ariaLabel="Bắt đầu">
        <Hero headingLevel={2} title="Thử với lịch hẹn của ngày mai" primaryAction={{ label: 'Dùng thử 14 ngày', href: '/sign-up' }} note="Gửi ảnh sổ hẹn chiều nay, sáng mai mở cửa là dùng." />
      </Section>
    </Page>
    <Footer
      label="Chân trang"
      brand={brand}
      groups={[
        { id: 'help', label: 'Hỗ trợ', links: [{ id: 'guide', label: 'Hướng dẫn', href: '/help' }, { id: 'contact', label: 'Gọi cho chúng tôi', href: '/contact' }] },
        { id: 'law', label: 'Pháp lý', links: [{ id: 'privacy', label: 'Quyền riêng tư', href: '/privacy' }, { id: 'terms', label: 'Điều khoản', href: '/terms' }] },
      ]}
      legal={<Text role="caption" tone="muted">© 2026 Mở Cửa</Text>}
    />
  </>
);
