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
    'Adding to the basket reserves nothing. You order on ShowMeOut’s order page, which shows the full amount with delivery, after confirming your email with a one-time code.',
    'The shop then confirms or refuses. It can only lower the amount, and has to ask you when it cannot send everything. Until the parcel is sent you can cancel through the link in your email.',
    'You pay the shop in cash on delivery. ShowMeOut takes no payment and never holds your money.',
    'A shop with its own website takes the order there, under its own terms.'] },
  { title: 'Prices and availability', lines: [
    'Prices and stock are snapshots from the shop, refreshed regularly. The shop checks both again before it accepts an order, so the price on its page is the one that counts.',
    'We hide a price once its snapshot is too old: fifteen minutes for a connected shop, seven days for a shop that imports a file.'] },
  { title: 'Delivery, returns and exchanges', lines: [
    'Each shop sets its own delivery fee, delivery time and return window. You see that shop’s terms on its checkout page, and the exact fee before you order.',
    'Ask for a return or an exchange through your order link, or contact the shop that sold the item.'] },
  { title: 'Your data', lines: [
    'Shopping as a guest needs no account. Your conversation and basket live in your browser session and are deleted when it ends.',
    'Recipient details are typed on the checkout page and go to that shop. The assistant never asks for card numbers, passwords or one-time codes.',
    'Your order link opens the order without a password, so do not pass it on. It stops working 30 days after the order ends.'] },
  { title: 'The assistant', lines: [
    'The assistant answers from what the catalogue states. It can be wrong about anything the catalogue does not say, so treat its words as help, not as a promise.',
    'It never buys for you: every change to the basket and every order is a button you press yourself.'] },
  { title: 'Complaints', lines: [
    'About a product or a delivery: send a complaint through your order link. The shop and ShowMeOut both get it. The shop has 48 hours to answer, then ShowMeOut steps in.',
    'About ShowMeOut itself: support@showmeout.example.'] },
];

export const platformPolicyVi: PlatformPolicySection[] = [
  { title: 'Vai trò của ShowMeOut', lines: [
    'ShowMeOut giúp bạn tìm sản phẩm trong danh mục của các shop tham gia, lưu giỏ và chuyển bạn đến shop để xác nhận đơn.',
    'Shop là bên bán. Hợp đồng mua bán được lập giữa bạn và shop.'] },
  { title: 'Đơn hàng và thanh toán', lines: [
    'Thêm vào giỏ chưa giữ hàng. Bạn đặt trên trang đặt hàng của ShowMeOut, thấy đủ tổng tiền gồm phí giao, sau khi xác thực email bằng mã một lần.',
    'Sau đó shop xác nhận hoặc từ chối. Shop chỉ được giảm tổng tiền, và phải hỏi bạn khi không gửi đủ hàng. Trước khi hàng được gửi, bạn hủy được qua link trong email.',
    'Bạn trả tiền mặt cho shop khi nhận hàng. ShowMeOut không thu và không giữ tiền của bạn.',
    'Shop có web riêng thì nhận đơn trên web của shop, theo điều khoản của shop đó.'] },
  { title: 'Giá và tồn kho', lines: [
    'Shop cập nhật giá và tồn kho theo từng đợt và kiểm tra lại trước khi nhận đơn. Giá trên trang của shop là giá cuối cùng.',
    'ShowMeOut ẩn giá khi dữ liệu đã quá cũ: 15 phút với shop kết nối trực tiếp, 7 ngày với shop nhập file.'] },
  { title: 'Giao hàng và đổi trả', lines: [
    'Mỗi shop quy định phí, thời gian giao và thời hạn đổi trả. Bạn xem chính sách trên trang đặt hàng và biết đúng phí giao trước khi đặt.',
    'Gửi yêu cầu đổi trả qua link đơn hàng, hoặc liên hệ shop đã bán hàng.'] },
  { title: 'Dữ liệu của bạn', lines: [
    'Khách có thể mua mà không cần tài khoản. Trò chuyện và giỏ hàng được xóa khi phiên khách kết thúc.',
    'Bạn nhập thông tin người nhận trên trang đặt hàng, thông tin này được gửi cho shop. Trợ lý không yêu cầu số thẻ, mật khẩu hay mã xác thực.',
    'Link đơn hàng mở được mà không cần mật khẩu, nên đừng chuyển cho người khác. Link hết hạn 30 ngày sau khi đơn kết thúc.'] },
  { title: 'Trợ lý mua sắm', lines: [
    'Trợ lý dựa vào danh mục và có thể trả lời sai về những chi tiết chưa được công bố. Câu trả lời chỉ để tham khảo.',
    'Bạn tự thao tác để thay đổi giỏ và xác nhận từng đơn.'] },
  { title: 'Khiếu nại', lines: [
    'Về sản phẩm hoặc giao hàng, hãy gửi khiếu nại qua link đơn hàng. Shop và ShowMeOut đều nhận được. Shop có 48 giờ để trả lời, quá hạn ShowMeOut sẽ xử lý.',
    'Về ShowMeOut, liên hệ support@showmeout.example.'] },
];
