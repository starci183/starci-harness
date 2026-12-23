import { Accordion, Avatar, Button, Cluster, DescriptionList, Inset, Page, Section, Stack, SurfaceCard, Text } from '../../../common/index.js';

const noop = (): void => undefined;

export const DetailPage = () => (
  <Page
    measure="reading"
    header={{
      breadcrumbs: { label: 'Đường dẫn', items: [{ id: 'all', label: 'Khách hàng', href: '/customers' }, { id: 'ha', label: 'Trần Thu Hà' }] },
      title: 'Trần Thu Hà',
      mark: <Avatar name="Trần Thu Hà" size="lg" isDecorative />,
      meta: '34 tuổi · 0900 000 128 · khách từ tháng 3/2025',
    }}
  >
    <Section title="Báo giá chờ bạn duyệt" fact="BS. Minh soạn lúc 10:12" headingLevel={2}>
      <SurfaceCard
        ariaLabel="Báo giá trẻ hoá da 8 buổi"
        actions={<Cluster gap="inline"><Button variant="primary" onPress={noop}>Duyệt và gửi qua Zalo</Button><Button onPress={noop}>Sửa báo giá</Button></Cluster>}
      >
        <Stack gap="section">
          <Stack gap="identity">
            <Text role="label.item">Trẻ hoá da bằng laser, 8 buổi</Text>
            <Text role="figure" unit="đ">9.600.000</Text>
          </Stack>
          <DescriptionList
            items={[
              { id: 'list', term: 'Giá lẻ', description: '10.800.000 đ, mỗi buổi 1.350.000 đ' },
              { id: 'off', term: 'Bớt', description: '1.200.000 đ vì trả theo liệu trình' },
              { id: 'first', term: 'Trả trước', description: '2.880.000 đ, là 30%' },
            ]}
          />
          <Inset label="Chị Hà sẽ nhận"><Text>Chào chị Hà, bác sĩ Minh gửi chị báo giá 8 buổi trẻ hoá da, làm sau khi xong liệu trình nám. Chị trả trước 30%, còn lại chia đều theo từng buổi. Giá giữ đến hết ngày 31/12.</Text></Inset>
        </Stack>
      </SurfaceCard>
    </Section>
    <Section
      kind="list"
      layout="settings"
      title="Đang chăm sóc"
      headingLevel={2}
      empty={null}
      items={[
        { id: 'next', title: 'Lần hẹn tới', description: 'Hôm nay 14:00, phòng 2', action: { label: 'Dời lịch', press: noop } },
        { id: 'doctor', title: 'Bác sĩ', description: 'Lê Quang Minh', action: { label: 'Đổi', press: noop } },
        { id: 'allergy', title: 'Dị ứng', description: 'Hydroquinone, ghi ngày 04/03/2025', action: { label: 'Đổi', press: noop } },
      ]}
    />
    <Accordion
      label="Hồ sơ của chị Hà"
      items={[
        { id: 'visits', title: 'Các lần khám', summary: '6 lần, gần nhất 09/12', content: <Text>09/12: soi da, nám mảng hai bên gò má, da khoẻ đủ để bắn laser.</Text> },
        { id: 'paid', title: 'Đã trả', summary: '12.400.000 đ, không nợ', content: <Text>Lần gần nhất 1.350.000 đ ngày 09/12, chuyển khoản.</Text> },
        { id: 'photos', title: 'Ảnh trước và sau', summary: '14 ảnh', content: <Text>Bộ ảnh ngày 09/12 có 4 góc, chụp cùng ánh sáng với bộ đầu.</Text> },
      ]}
    />
  </Page>
);
