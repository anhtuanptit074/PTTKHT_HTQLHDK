import { useEffect } from 'react';
import { Icon } from './Icon';
import type { IconName } from './Icon';
import './user-guide.css';

const steps: {
  id: string;
  title: string;
  short: string;
  icon: IconName;
  role: string;
  location: string;
  introduction: string;
  instructions: string[];
  result: string;
  note?: string;
}[] = [
  {
    id: 'dang-ky',
    title: 'Đăng ký và đăng nhập',
    short: 'Đăng ký tài khoản',
    icon: 'users',
    role: 'Chủ website',
    location: 'Trang Đăng ký → Đăng nhập',
    introduction: 'Tạo tài khoản chủ tài sản để khai báo website do bạn quản lý.',
    instructions: [
      'Chọn Bắt đầu ngay hoặc Tạo tài khoản trên website.',
      'Nhập họ tên, tên đăng nhập và mật khẩu; nhập lại mật khẩu để xác nhận. Tên đăng nhập dài 3–64 ký tự, dùng chữ không dấu, số, dấu chấm, gạch dưới hoặc gạch ngang. Mật khẩu dài 12–256 ký tự.',
      'Chọn Tạo tài khoản chủ tài sản. Khi tạo thành công, chuyển đến Đăng nhập và dùng tài khoản vừa đăng ký.',
    ],
    result: 'Bạn vào được không gian làm việc bằng tài khoản của mình.',
    note: 'Tự đăng ký chỉ tạo tài khoản chủ tài sản. Quyền ATTT, vận hành quét, khắc phục và kiểm toán do quản trị viên cấp theo nhiệm vụ.',
  },
  {
    id: 'khai-bao',
    title: 'Khai báo website',
    short: 'Khai báo website',
    icon: 'globe',
    role: 'Chủ website',
    location: 'Tài sản & phạm vi → Khai báo tài sản',
    introduction:
      'Mỗi website được quản lý như một tài sản, gắn với chủ sở hữu và phạm vi kiểm tra.',
    instructions: [
      'Trong menu ứng dụng, mở Tài sản & phạm vi rồi chọn Khai báo tài sản.',
      'Điền Mã tài sản, Tên website và URL gốc có giao thức HTTP/HTTPS, ví dụ https://website.example. Chọn môi trường Test, Staging hoặc Production phù hợp.',
      'Kiểm tra Chủ tài sản, Mức quan trọng nghiệp vụ và Phân loại dữ liệu. Đánh dấu Công khai trên Internet nếu phù hợp với website của bạn.',
      'Chọn Lưu thay đổi. Mở chi tiết tài sản vừa tạo để tiếp tục khai báo phạm vi quét.',
      'Trong Xác minh quyền kiểm soát website, chọn File hoặc DNS TXT và tạo mã. Đặt file đúng URL được hướng dẫn hoặc thêm bản ghi TXT với đúng giá trị, rồi chọn Kiểm tra xác minh. Chờ trạng thái Đã xác minh trước khi gửi duyệt kế hoạch quét.',
    ],
    result: 'Website xuất hiện trong danh sách tài sản mà bạn được phép xem.',
    note: 'Mã xác minh có hạn 30 phút, kết quả có hiệu lực 30 ngày. Đổi URL hoặc chủ tài sản phải xác minh lại. Quản trị viên phân công nhân sự phụ trách; xác minh quyền kiểm soát không thay thế sự cho phép kiểm thử.',
  },
  {
    id: 'pham-vi',
    title: 'Xác nhận và phê duyệt phạm vi',
    short: 'Xác nhận phạm vi',
    icon: 'shield',
    role: 'Chủ website · Bộ phận ATTT',
    location: 'Chi tiết tài sản → Phiên bản phạm vi quét',
    introduction:
      'Phạm vi xác định phần website được phép kiểm tra và thời gian được phép thực hiện.',
    instructions: [
      'Trong chi tiết tài sản, chọn + Phiên bản phạm vi để tạo phạm vi mới; dùng Sửa phạm vi khi cần điều chỉnh bản nháp.',
      'Nhập lý do thay đổi. Kiểm tra Luật phạm vi: mục tiêu Domain, Subdomain hoặc URL; quy tắc Cho phép/Loại trừ và cách khớp Exact/Prefix. Luật loại trừ được ưu tiên.',
      'Thiết lập khung giờ cho phép quét và kiểm tra thời lượng dự kiến, sau đó lưu. Chủ tài sản chọn Xác nhận phạm vi và nhập lý do xác nhận.',
      'Bộ phận ATTT phụ trách xem xét và chọn Phê duyệt phạm vi. Nếu phạm vi bị từ chối, làm rõ yêu cầu với người phụ trách và tạo phiên bản phù hợp để xác nhận lại.',
    ],
    result: 'Phạm vi chuyển từ Bản nháp → Chờ phê duyệt → Đã phê duyệt khi được chấp thuận.',
    note: 'Chủ tài sản xác nhận quyền kiểm thử; bộ phận ATTT phê duyệt phạm vi và hiệu lực. Chỉ phạm vi đã duyệt, còn hiệu lực mới được dùng để lập kế hoạch quét.',
  },
  {
    id: 'lap-lich',
    title: 'Lập lịch quét định kỳ',
    short: 'Lập lịch quét',
    icon: 'calendar',
    role: 'Người vận hành quét · Bộ phận ATTT',
    location: 'Kế hoạch quét → Tạo kế hoạch',
    introduction:
      'Người vận hành được phân công tạo kế hoạch dựa trên phạm vi và cấu hình quét đã được duyệt.',
    instructions: [
      'Chuẩn bị phạm vi đã phê duyệt và cấu hình quét đang hoạt động. Cấu hình do người vận hành tạo và bộ phận ATTT phê duyệt trong mục Cấu hình quét.',
      'Mở Kế hoạch quét, chọn Tạo kế hoạch. Nhập mã, tên kế hoạch; chọn Phạm vi đã duyệt, Cấu hình quét đã duyệt và người vận hành phù hợp.',
      'Chọn Chu kỳ quét theo ngày, tuần hoặc tháng; kiểm tra Múi giờ, Bắt đầu hiệu lực và ngày kết thúc nếu có. Xem đề xuất lịch để bảo đảm lần quét nằm trong khung giờ và hiệu lực phạm vi.',
      'Lưu kế hoạch rồi chọn Gửi kế hoạch để duyệt. Bộ phận ATTT chọn Xét duyệt kế hoạch. Khi được chấp thuận và kế hoạch hoạt động, hệ thống thực hiện các kỳ quét đến hạn nếu máy quét sẵn sàng.',
    ],
    result: 'Kế hoạch ở trạng thái Đang hoạt động và hiển thị kỳ quét tiếp theo.',
    note: 'Chủ website không tự có quyền vận hành quét sau khi đăng ký. Nếu không thấy nút tạo kế hoạch, liên hệ người vận hành hoặc quản trị viên để kiểm tra phân công và quyền.',
  },
  {
    id: 'ket-qua',
    title: 'Xem kết quả và theo dõi khắc phục',
    short: 'Xem kết quả',
    icon: 'chart',
    role: 'Người dùng có quyền trên tài sản',
    location: 'Lần quét & báo cáo → Phát hiện → Khắc phục & xác minh',
    introduction: 'Theo dõi từng lần quét và các phát hiện trong phạm vi tài sản được cấp quyền.',
    instructions: [
      'Mở Lần quét & báo cáo. Tìm theo website, phạm vi hoặc trạng thái rồi mở chi tiết lần quét cần xem.',
      'Kiểm tra cả trạng thái thực thi và trạng thái báo cáo. Khi lần quét Hoàn thành và báo cáo Đã xử lý, xem các phát hiện được ghi nhận.',
      'Mở Phát hiện để xem mức độ và trạng thái xử lý. Bộ phận ATTT đánh giá, phân loại và phân công khắc phục theo nhiệm vụ.',
      'Theo dõi phiếu trong Khắc phục & xác minh. Người được giao cập nhật tiến độ, hồ sơ và bằng chứng; đội ngũ phụ trách kiểm tra lại trước khi kết luận đóng hoặc mở lại phát hiện.',
    ],
    result: 'Bạn biết lần quét đã xử lý đến đâu, phát hiện nào cần chú ý và tiến độ khắc phục.',
    note: 'Tải báo cáo gốc chỉ có ở những vai trò được cấp quyền và có thể yêu cầu lý do truy cập. Kết quả chỉ phản ánh phần website đã kiểm tra.',
  },
];

export function UserGuide({ sessionName }: { sessionName?: string }) {
  useEffect(() => {
    const previous = document.title;
    document.title = 'Hướng dẫn sử dụng | HTQLHDK';
    return () => {
      document.title = previous;
    };
  }, []);
  return (
    <main id="public-main" className="guide-page">
      <section className="guide-hero">
        <div className="public-container">
          <nav className="guide-breadcrumb" aria-label="Đường dẫn trang">
            <a href="/">Trang chủ</a>
            <span>/</span>
            <span>Hướng dẫn sử dụng</span>
          </nav>
          <span className="public-kicker">
            <Icon name="file" width="16" height="16" /> TÀI LIỆU DÀNH CHO NGƯỜI DÙNG
          </span>
          <h1>Hướng dẫn sử dụng</h1>
          <p>
            Từ tạo tài khoản đến xem kết quả. Làm theo 5 bước để đưa website vào kế hoạch kiểm tra
            định kỳ.
          </p>
          <div className="guide-hero-actions">
            <a className="primary" href={sessionName ? '/app' : '/dang-ky'}>
              {sessionName ? 'Vào không gian làm việc' : 'Tạo tài khoản'}
              <Icon name="arrow" width="17" height="17" />
            </a>
            {!sessionName && (
              <a className="secondary" href="/dang-nhap">
                Đã có tài khoản? Đăng nhập
              </a>
            )}
          </div>
        </div>
      </section>
      <div className="public-container guide-layout">
        <aside className="guide-outline">
          <nav aria-label="Mục lục hướng dẫn">
            <p>TRONG HƯỚNG DẪN NÀY</p>
            {steps.map((step, index) => (
              <a href={`#${step.id}`} key={step.id}>
                <span>0{index + 1}</span>
                {step.short}
              </a>
            ))}
            <a href="#can-ho-tro" className="guide-help-link">
              <Icon name="finding" width="17" height="17" /> Khi cần hỗ trợ
            </a>
          </nav>
          <div className="guide-outline-note">
            <Icon name="users" />
            <p>Các nút thao tác xuất hiện theo vai trò và tài sản bạn được phân công.</p>
          </div>
        </aside>
        <div className="guide-content">
          <div className="guide-intro">
            <Icon name="shield" />
            <p>
              <strong>Trước khi bắt đầu</strong>Chuẩn bị URL website và quyền kiểm thử. Chủ tài sản,
              người vận hành và bộ phận an toàn thông tin (ATTT) cùng phối hợp trong quy trình dưới
              đây.
            </p>
          </div>
          {steps.map((step, index) => (
            <section
              className="guide-step"
              id={step.id}
              key={step.id}
              aria-labelledby={`title-${step.id}`}
            >
              <header className="guide-step-heading">
                <span className="guide-step-number">0{index + 1}</span>
                <div>
                  <span className="guide-role">{step.role}</span>
                  <h2 id={`title-${step.id}`}>{step.title}</h2>
                </div>
                <Icon className="guide-step-icon" name={step.icon} width="25" height="25" />
              </header>
              <p className="guide-step-introduction">{step.introduction}</p>
              <div className="guide-location">
                <Icon name="layers" width="15" height="15" />
                <span>{step.location}</span>
              </div>
              <ol className="guide-instructions">
                {step.instructions.map((instruction, item) => (
                  <li key={instruction}>
                    <span>{item + 1}</span>
                    <p>{instruction}</p>
                  </li>
                ))}
              </ol>
              <div className="guide-result">
                <Icon name="check" width="18" height="18" />
                <p>
                  <strong>Kết quả cần đạt</strong>
                  {step.result}
                </p>
              </div>
              {step.note && <p className="guide-note">{step.note}</p>}
            </section>
          ))}
          <section className="guide-help" id="can-ho-tro">
            <span className="public-kicker">GIẢI ĐÁP NHANH</span>
            <h2>Chưa thực hiện được một bước?</h2>
            <details>
              <summary>Không thấy website hoặc nút thao tác</summary>
              <p>
                Kiểm tra tài khoản đang đăng nhập và tài sản được phân công. Các quyền được cấp
                riêng theo nhiệm vụ; liên hệ quản trị viên nếu thiếu quyền. Một số nút chỉ xuất hiện
                khi hồ sơ ở trạng thái phù hợp.
              </p>
            </details>
            <details>
              <summary>Không chọn được phạm vi hoặc cấu hình để lập lịch</summary>
              <p>
                Phạm vi phải đã được phê duyệt, còn hiệu lực; cấu hình quét phải đang hoạt động. Nhờ
                người phụ trách kiểm tra trạng thái và thời gian cho phép quét trước khi tạo kế
                hoạch.
              </p>
            </details>
            <details>
              <summary>Đến lịch nhưng chưa có kết quả quét</summary>
              <p>
                Kiểm tra kế hoạch có đang hoạt động và kỳ quét đã đến hạn chưa. Người vận hành cần
                kiểm tra máy quét, kết nối đến website và trạng thái lần quét. Nếu báo cáo chưa được
                xử lý, chưa thể xem đầy đủ phát hiện.
              </p>
            </details>
            <details>
              <summary>Thời gian quét không đúng như dự kiến</summary>
              <p>
                Đối chiếu múi giờ trong kế hoạch, thời điểm bắt đầu và khung giờ phạm vi. Giao diện
                hiển thị nhiều mốc theo UTC+07; cần kiểm tra cả thời lượng để lần quét nằm trọn
                trong thời gian được phép.
              </p>
            </details>
          </section>
          <div className="guide-end">
            <Icon name="check" />
            <div>
              <strong>Đã nắm rõ quy trình?</strong>
              <p>
                {sessionName
                  ? 'Quay lại ứng dụng để tiếp tục công việc của bạn.'
                  : 'Tạo tài khoản chủ tài sản hoặc đăng nhập để bắt đầu.'}
              </p>
            </div>
            <a className="primary" href={sessionName ? '/app' : '/dang-nhap'}>
              {sessionName ? 'Vào ứng dụng' : 'Đăng nhập'}
              <Icon name="arrow" width="16" height="16" />
            </a>
          </div>
        </div>
      </div>
    </main>
  );
}
