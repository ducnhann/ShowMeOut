// ShowMeOut's own terms, shown wherever a shopper asks what the platform promises: the web agent and the Claude view.
// They belong to the platform, not to any shop, so they ship with the code and need no network read. Each shop's own shipping,
// returns and contact text lives with that shop and appears on its checkout page, where the buyer confirms the order.
// Plain text only: every title and line is rendered with textContent, never as markup.
export type PlatformPolicySection = { title: string; lines: string[] };
export const platformPolicyVersion = '2026-12-25';
export const platformPolicyTitle = 'ShowMeOut terms';
export const platformPolicyLead = 'What ShowMeOut is responsible for, and what each shop is responsible for.';
export const platformPolicy: PlatformPolicySection[] = [
  { title: 'What ShowMeOut does', lines: [
    'ShowMeOut is a shopping assistant over the catalogues of shops that join the platform. We show products, keep your basket and hand you to the shop to confirm the order.',
    'We never sell anything ourselves. The sales contract is between you and the shop you buy from.'] },
  { title: 'Orders and payment', lines: [
    'Adding to the basket reserves nothing. An order exists only after you confirm it on the shop’s own page.',
    'This is a synthetic demonstration: no payment is taken and no real goods are shipped.'] },
  { title: 'Prices and availability', lines: [
    'Prices and stock are snapshots from the shop, refreshed regularly. The shop checks both again before it accepts an order, so the price on its page is the one that counts.',
    'We hide a price once its snapshot is too old: fifteen minutes for a connected shop, seven days for a shop that imports a file.'] },
  { title: 'Delivery, returns and exchanges', lines: [
    'Each shop sets its own delivery fee, delivery time and return window. You see that shop’s terms on its checkout page before you confirm.',
    'Requests to return or exchange go to the shop that sold the item. ShowMeOut passes nothing on for you.'] },
  { title: 'Your data', lines: [
    'Shopping as a guest needs no account. Your conversation and basket live in your browser session and are deleted when it ends.',
    'Recipient details are typed on the shop’s page and go to that shop. The assistant never asks for card numbers, passwords or one-time codes.'] },
  { title: 'The assistant', lines: [
    'The assistant answers from what the catalogue states. It can be wrong about anything the catalogue does not say, so treat its words as help, not as a promise.',
    'It never buys for you: every change to the basket and every order is a button you press yourself.'] },
  { title: 'Complaints', lines: [
    'About a product, a delivery or a refund: contact the shop, whose details are on its checkout page.',
    'About ShowMeOut itself: support@showmeout.example.'] },
];

export const platformPolicyVi: PlatformPolicySection[] = [
  { title: 'Vai trò của ShowMeOut', lines: [
    'ShowMeOut giúp bạn tìm sản phẩm trong danh mục của các shop tham gia, lưu giỏ và chuyển bạn đến shop để xác nhận đơn.',
    'Shop là bên bán. Hợp đồng mua bán được lập giữa bạn và shop.'] },
  { title: 'Đơn hàng và thanh toán', lines: [
    'Thêm vào giỏ chưa giữ hàng. Đơn chỉ được đặt sau khi bạn xác nhận trên trang của shop.',
    'Đây là bản mô phỏng. Không thu tiền và không giao hàng thật.'] },
  { title: 'Giá và tồn kho', lines: [
    'Shop cập nhật giá và tồn kho theo từng đợt và kiểm tra lại trước khi nhận đơn. Giá trên trang của shop là giá cuối cùng.',
    'ShowMeOut ẩn giá khi dữ liệu đã quá cũ: 15 phút với shop kết nối trực tiếp, 7 ngày với shop nhập file.'] },
  { title: 'Giao hàng và đổi trả', lines: [
    'Mỗi shop quy định phí, thời gian giao và thời hạn đổi trả. Xem chính sách trên trang shop trước khi xác nhận.',
    'Gửi yêu cầu đổi trả trực tiếp cho shop đã bán hàng. ShowMeOut không chuyển tiếp yêu cầu.'] },
  { title: 'Dữ liệu của bạn', lines: [
    'Khách có thể mua mà không cần tài khoản. Trò chuyện và giỏ hàng được xóa khi phiên khách kết thúc.',
    'Bạn nhập thông tin người nhận trực tiếp trên trang của shop. Trợ lý không yêu cầu số thẻ, mật khẩu hay mã xác thực.'] },
  { title: 'Trợ lý mua sắm', lines: [
    'Trợ lý dựa vào danh mục và có thể trả lời sai về những chi tiết chưa được công bố. Câu trả lời chỉ để tham khảo.',
    'Bạn tự thao tác để thay đổi giỏ và xác nhận từng đơn.'] },
  { title: 'Khiếu nại', lines: [
    'Về sản phẩm, giao hàng hoặc hoàn tiền, hãy liên hệ shop theo thông tin trên trang xác nhận.',
    'Về ShowMeOut, liên hệ support@showmeout.example.'] },
];
