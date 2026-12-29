# Trang chủ, công việc cá nhân (gallery: home/signed-in, route /)

Mục tiêu: Sau khi đăng nhập, mỗi người xem việc của mình và đánh dấu việc vừa làm xong.

Thao tác: cần API: tasks để xem theo từng trang, createTask để thêm, updateTask để đổi tên hoặc thay trạng thái, deleteTask để xóa. authClient.signOut kết thúc phiên.

Dữ liệu: id xác định dòng, title là tên đã bỏ khoảng trắng hai đầu, dài từ 1 đến 120 ký tự. done ghi nhận việc đã xong.

| Tên công việc | Trạng thái |
| --- | --- |
| Gửi báo giá cho chị Hạnh | Chưa xong |
| Chốt lịch giao hàng sáng thứ Sáu | Đã xong |
| Kiểm tra số lượng hộp giấy còn lại trong kho | Chưa xong |
| Đặt in nhãn mới | Đã xong |
| Đối chiếu hóa đơn tháng này | Chưa xong |

Trạng thái: Danh sách, Chưa có việc, Đang tải, Lỗi tải danh sách, Kiểm tra tên, Thêm công việc, Thao tác trên một việc, Xác nhận xóa, Đang cập nhật, Chưa lưu được, Tải thêm, Lỗi tải thêm. Không vẽ khách chưa đăng nhập, trang hướng dẫn và trang tài khoản vì các phần đó giữ nguyên. Không có bộ lọc, trang chi tiết hay bước làm quen riêng.

Quyền: Chỉ người đang đăng nhập thao tác trên việc của mình. Xóa cần xác nhận tên việc trước khi gửi.

Grammar: Core, console. WorkspaceShell và TopBar giữ tên ứng dụng. Page measure="reading" chứa Section kind="list". Mỗi dòng có title, description, action và menu. Dialog chứa Form và Input cho tên. AlertDialog xác nhận xóa. EmptyNotice, Section.isLoading, Button.isPending và Toast phân biệt lúc chờ với lỗi.

Hành động chính: Thêm công việc. Khi chưa có việc, nút nằm trong thông báo trống. Khi đã có việc, nút nằm ở đầu danh sách và dùng kiểu border của Section. Lúc chỉnh sửa, chỉ nút gửi biểu mẫu mang màu nhấn.

Lọc: Việc mới nhất trước, theo createdAt rồi id giảm dần. Xem thêm lấy trang kế tiếp khi còn dữ liệu.

Việc đổi: Danh sách nằm trước các liên kết và thông tin phiên để người đã đăng nhập thấy việc ngay. Đưa lệnh đổi tên và xóa vào menu của từng dòng để chừa chỗ cho tên dài trên điện thoại. Giữ nguyên đăng xuất và hướng dẫn.

Xung đột: Không có. Mục example trong tài liệu mẫu mô tả bản ghi khác với công việc cá nhân.

## Thao tác và phản hồi

- Chọn nút bằng chuột, chạm hoặc Tab rồi Enter hay Space. Mũi tên di chuyển trong menu. Escape hủy và trả tiêu điểm về nơi mở.
- Khi thêm hoặc đổi tên, Enter gửi biểu mẫu. Hủy bỏ thay đổi. Tên không hợp lệ hiện lỗi ngay dưới ô nhập. Lỗi lưu giữ nguyên nội dung để sửa và gửi lại.
- Khi xóa, đặt tiêu điểm vào Hủy. Chỉ khi người dùng xác nhận và máy chủ báo thành công mới bỏ dòng.
- Đang xử lý thì chỉ nút vừa nhấn báo bận. Giữ nội dung cũ đến khi nhận kết quả. Lỗi tải thêm giữ các dòng đã có và chỉ thử lại trang kế tiếp.
- Cùng thứ tự đọc trên hai khổ. Section cho tên dài xuống dòng. Nút Hoàn thành vẫn trên một dòng.

## Từ ngữ

| Tiếng Việt | English |
| --- | --- |
| Công việc của tôi | My tasks |
| Thêm công việc | Add task |
| Tên công việc | Task title |
| Chưa xong / Đã xong | Open / Done |
| Hoàn thành / Mở lại | Complete / Reopen |
| Đổi tên / Xóa | Rename / Delete |
| Hủy / Lưu / Thêm | Cancel / Save / Add |
| Xem thêm / Thử lại | Show more / Try again |
| Nhập tên công việc từ 1 đến 120 ký tự. | Enter a task title between 1 and 120 characters. |
| Chưa có công việc nào | No tasks yet |
| Chưa tải được công việc | Could not load tasks |
| Chưa tải thêm được công việc | Could not load more tasks |
| Xóa công việc? | Delete task? |
| Bạn không thể hoàn tác. | You cannot undo this. |
| Chưa lưu được thay đổi | Could not save changes |
