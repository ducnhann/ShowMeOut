// The Portal's Vietnamese text. Pages take it by key, so that another language is another file with the same keys (PLAN.md P2-08).
export const vi={
  readiness:{
    title:'Kiểm tra & xem thử',eyebrow:'Shop của bạn',lead:'Xem shop còn thiếu gì trước khi hiển thị với AI, và thử tìm sản phẩm như AI.',refresh:'Tải lại',unavailable:'Chưa kiểm tra được. Hãy tải lại trang sau ít phút.',
    blockersTitle:'Việc bắt buộc',ready:'Shop đã đủ điều kiện hiển thị với AI.',unchecked:'Chưa kiểm tra được chính sách của shop. Hãy tải lại trang sau ít phút.',left:'việc còn lại',fix:'Sửa',
    blockers:{not_approved:'Shop chưa được ShowMeOut duyệt, hoặc đang bị tạm khóa.',no_source:'Chưa có nguồn sản phẩm đang chạy với một lần nhập thành công.',
      no_approved_product:'Chưa có sản phẩm hợp lệ nào được duyệt. Sản phẩm cần có tên, ảnh HTTPS, giá lớn hơn 0 và đường dẫn HTTPS.',
      policies_missing:'Chưa điền chính sách Giao hàng hoặc Đổi trả của shop.',terms_outdated:'Chưa đồng ý bản điều khoản hiện tại của ShowMeOut.'},
    waitingNow:'Đang chờ ShowMeOut duyệt.',
    warningsTitle:'Nên xem lại',
    warnings:{prices_hidden:'{n} phân loại đang ẩn giá vì dữ liệu cũ. Người mua thấy “Xem giá tại cửa hàng”.',other_website:'{n} đường dẫn sản phẩm không thuộc website đã khai.',
      website_unknown:'Chưa khai website nên chưa đối chiếu được đường dẫn sản phẩm.',details_missing:'{n} phân loại thiếu danh mục ShowMeOut nhận ra, hoặc thiếu kích cỡ và màu.',
      restricted_words:'{n} phân loại có từ thuộc nhóm hạn chế. ShowMeOut sẽ xem kỹ hơn.',waiting_review:'{n} sản phẩm đang chờ ShowMeOut duyệt.'},
    scoreTitle:'Điểm chất lượng dữ liệu',scoreNote:'Điểm chỉ để tham khảo và không chặn shop. Đây là trung bình của các phân loại AI có thể tìm thấy.',average:'Trung bình',noScore:'Chưa có sản phẩm để chấm điểm.',
    bands:{good:'Tốt',needs_work:'Cần cải thiện',weak:'Yếu'},products:'Sản phẩm',approved:'Đã duyệt',waiting:'Chờ duyệt',common:'Lỗi phổ biến',csv:'Tải danh sách cần sửa (CSV)',
    issues:{no_image:'Thiếu ảnh HTTPS',no_price:'Giá bằng 0',price_hidden:'Giá đã quá hạn',unclear_title:'Tên quá ngắn, viết hoa toàn bộ hoặc chỉ là mã',url_not_https:'Đường dẫn không phải HTTPS',
      other_website:'Đường dẫn không thuộc website của shop',stock_unknown:'Không biết còn hàng hay không',no_category:'Thiếu danh mục ShowMeOut nhận ra',no_options:'Thiếu kích cỡ và màu',restricted_words:'Có từ thuộc nhóm hạn chế'},
    csvHeader:['Mã phân loại','Tên','Điểm','Cần sửa'],
    previewTitle:'Xem thử như AI',previewNote:'Đây là dữ liệu AI nhận được khi tìm trong sản phẩm của shop, không phải câu trả lời của AI. Không có mô hình AI nào được gọi.',
    query:'Khách hỏi gì?',example:'áo thun dưới 200k',search:'Tìm thử',tryOne:'Thử với:',cards:'Thẻ sản phẩm',data:'Dữ liệu AI nhận',notShown:'Chưa hiển thị với AI — chờ duyệt',
    none:'Không tìm thấy sản phẩm phù hợp. Thử từ khác, hoặc kiểm tra tên và danh mục.',found:'{n} phân loại',priceAtShop:'Xem giá tại cửa hàng',in_stock:'Còn hàng',out_of_stock:'Hết hàng',unknown:'Chưa rõ tình trạng',image:'Xem ảnh',open:'Mở trang sản phẩm',
    errors:{rate_limited:'Bạn đã thử nhiều lần. Hãy đợi một phút.',invalid_input:'Hãy nhập từ 1 đến 200 ký tự.'} as Record<string,string>,failed:'Không tìm thử được. Hãy thử lại.'
  },
  steps:['Tài khoản','Thông tin shop','Chờ duyệt','Kết nối sản phẩm','Chính sách','Kiểm tra & xem thử','Bật kênh AI'],
  platform:{
    readinessTitle:'Mức sẵn sàng của shop',shop:'Shop',step:'Bước hiện tại',score:'Điểm',blockers:'Mục chặn',unread:'Chưa đọc được',uncheckedPolicies:'chưa đọc được chính sách',noShops:'Chưa có shop nào đang hoạt động.',unavailable:'Chưa tải được mức sẵn sàng. Hãy tải lại trang.',
    reviewTitle:'Duyệt tất cả sản phẩm đạt chuẩn',reviewLead:'Đạt chuẩn: đang chờ duyệt, mọi phân loại có tên, ảnh HTTPS, giá lớn hơn 0, đường dẫn HTTPS, và không có từ thuộc nhóm hạn chế. Sản phẩm khác, và sản phẩm có hơn 100 phân loại, vẫn duyệt từng cái ở bảng bên dưới. Giá là giá lúc bạn mở danh sách.',
    reviewNone:'Không có shop nào đang chờ duyệt sản phẩm.',reviewUnavailable:'Chưa tải được danh sách chờ duyệt.',choose:'Chọn shop',view:'Xem danh sách',waitingOf:'{m} trên {n} sản phẩm chờ duyệt đạt chuẩn.',
    reviewEmpty:'Không có sản phẩm nào đạt chuẩn. Hãy duyệt từng sản phẩm ở bảng bên dưới.',product:'Sản phẩm',variants:'Phân loại',price:'Giá',image:'Ảnh',link:'Trang sản phẩm',
    approve:'Duyệt {n} sản phẩm trong danh sách này',more:'Danh sách chỉ hiện {n} sản phẩm đầu. Còn {m} sản phẩm đạt chuẩn cho lượt sau.',confirm:'Tôi đã xem danh sách này',
    done:'Đã duyệt {n} sản phẩm.',errors:{review_outdated:'Danh sách đã thay đổi sau khi bạn xem, nên chưa có sản phẩm nào được duyệt. Hãy xem lại danh sách mới.'} as Record<string,string>,failed:'Chưa duyệt được. Hãy thử lại.'
  }
};
export const fill=(text:string,values:Record<string,string|number>)=>text.replace(/\{(\w+)\}/g,(all,key)=>String(values[key]??all));
