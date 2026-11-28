import { useState } from 'react';
import type { FormEvent } from 'react';
import { request } from './api';
import './public-site.css';

export function entryPage(path: string): 'landing' | 'login' | 'register' | 'workspace' {
  if (path === '/dang-nhap') return 'login';
  if (path === '/dang-ky') return 'register';
  if (path === '/app') return 'workspace';
  return 'landing';
}

function Brand() {
  return (
    <a className="public-brand" href="/" aria-label="HTQLHDK — Trang chủ">
      <span className="brand-mark">H</span>
      <span>
        HTQLHDK<small>WEBSITE SECURITY</small>
      </span>
    </a>
  );
}

function Registration() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [created, setCreated] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    setError('');
    if (values.get('password') !== values.get('confirmPassword')) {
      setError('Mật khẩu xác nhận chưa khớp. Vui lòng nhập lại.');
      return;
    }
    setBusy(true);
    try {
      await request('auth/register', 'POST', {
        username: values.get('username'),
        displayName: values.get('displayName'),
        password: values.get('password'),
      });
      setCreated(true);
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : 'Chưa thể tạo tài khoản. Vui lòng thử lại.',
      );
    } finally {
      setBusy(false);
    }
  }
  if (created)
    return (
      <div className="public-created" role="status">
        <span className="public-success-icon">✓</span>
        <h1>Tài khoản đã sẵn sàng.</h1>
        <p>
          Đăng nhập để khai báo website đầu tiên của bạn. Phạm vi quét sẽ được xác nhận và phê duyệt
          trước khi thực hiện.
        </p>
        <a className="primary" href="/dang-nhap">
          Đến trang đăng nhập →
        </a>
      </div>
    );
  return (
    <>
      <span className="public-kicker">DÀNH CHO CHỦ SỞ HỮU TÀI SẢN</span>
      <h1>
        Bắt đầu bảo vệ
        <br />
        website của bạn.
      </h1>
      <p className="public-auth-description">
        Tạo tài khoản để khai báo website và theo dõi quá trình kiểm tra, khắc phục trong phạm vi
        của bạn.
      </p>
      <form className="public-auth-form" onSubmit={(event) => void submit(event)}>
        <label className="field">
          Họ và tên
          <input name="displayName" autoComplete="name" minLength={2} maxLength={120} required />
        </label>
        <label className="field">
          Tên đăng nhập
          <input
            name="username"
            autoComplete="username"
            minLength={3}
            maxLength={64}
            pattern="[A-Za-z0-9][A-Za-z0-9._\-]{2,63}"
            aria-describedby="username-hint"
            required
          />
          <small id="username-hint">
            3–64 ký tự: chữ không dấu, số, dấu chấm, gạch dưới hoặc gạch ngang.
          </small>
        </label>
        <label className="field">
          Mật khẩu
          <input
            name="password"
            type="password"
            autoComplete="new-password"
            minLength={12}
            maxLength={256}
            aria-describedby="password-hint"
            required
          />
          <small id="password-hint">Dùng mật khẩu riêng cho dịch vụ, từ 12 đến 256 ký tự.</small>
        </label>
        <label className="field">
          Xác nhận mật khẩu
          <input
            name="confirmPassword"
            type="password"
            autoComplete="new-password"
            minLength={12}
            maxLength={256}
            required
          />
        </label>
        {error && (
          <p className="error-banner" role="alert">
            {error}
          </p>
        )}
        <button className="primary" disabled={busy}>
          {busy ? 'Đang tạo tài khoản…' : 'Tạo tài khoản chủ tài sản →'}
        </button>
      </form>
      <p className="public-role-note">
        Tài khoản đăng ký không có quyền ATTT, vận hành quét, khắc phục hoặc quản trị. Các quyền này
        do quản trị viên cấp theo nhiệm vụ.
      </p>
      <p className="public-auth-switch">
        Đã có tài khoản? <a href="/dang-nhap">Đăng nhập</a>
      </p>
    </>
  );
}

export function PublicSite({
  page,
  onLogin,
  loading = false,
  error = '',
  sessionName,
}: {
  page: 'landing' | 'login' | 'register';
  onLogin?: (event: FormEvent<HTMLFormElement>) => Promise<void>;
  loading?: boolean;
  error?: string;
  sessionName?: string;
}) {
  return (
    <div className="public-site">
      <a className="public-skip" href="#public-main">
        Đến nội dung chính
      </a>
      <header className="public-header">
        <div className="public-container public-header-inner">
          <Brand />
          <nav aria-label="Điều hướng dịch vụ">
            <a href="/#dich-vu">Dịch vụ</a>
            <a href="/#quy-trinh">Quy trình</a>
            <a href="/#giai-dap">Giải đáp</a>
          </nav>
          <div className="public-account-actions">
            {sessionName ? (
              <a className="primary" href="/app">
                Vào không gian làm việc →
              </a>
            ) : (
              <>
                <a
                  className={page === 'login' ? 'public-nav-link active' : 'public-nav-link'}
                  href="/dang-nhap"
                  aria-current={page === 'login' ? 'page' : undefined}
                >
                  Đăng nhập
                </a>
                <a
                  className="primary"
                  href="/dang-ky"
                  aria-current={page === 'register' ? 'page' : undefined}
                >
                  Đăng ký chủ tài sản <span aria-hidden="true">↗</span>
                </a>
              </>
            )}
          </div>
        </div>
      </header>
      {page === 'landing' ? (
        <main id="public-main" className="public-main">
          <section className="public-hero public-container">
            <div className="public-hero-copy">
              <span className="public-kicker">
                <i /> QUÉT LỖ HỔNG WEBSITE ĐỊNH KỲ
              </span>
              <h1>
                Chủ động phát hiện.
                <br />
                <span>Theo sát khắc phục.</span>
              </h1>
              <p>
                Hiểu rủi ro của website qua từng lần quét. Quản lý lịch kiểm tra, kết quả và quá
                trình khắc phục trong một không gian làm việc.
              </p>
              <div className="public-hero-actions">
                <a className="primary" href={sessionName ? '/app' : '/dang-ky'}>
                  {sessionName ? 'Vào không gian làm việc' : 'Đăng ký chủ tài sản'}{' '}
                  <span aria-hidden="true">→</span>
                </a>
                <a className="public-text-link" href="#quy-trinh">
                  Tìm hiểu quy trình <span aria-hidden="true">↘</span>
                </a>
              </div>
              <p className="public-hero-footnote">
                Dành cho website bạn quản lý hoặc được phép kiểm thử.
              </p>
            </div>
            <div
              className="public-flow-visual"
              aria-label="Minh họa quy trình quản lý quét website"
            >
              <div className="public-flow-top">
                <span>
                  <i /> KHÔNG GIAN BẢO MẬT WEBSITE
                </span>
                <span aria-hidden="true">•••</span>
              </div>
              <div className="public-flow-domain">
                <span aria-hidden="true">◎</span>
                <div>
                  <small>TÀI SẢN CỦA BẠN</small>
                  <strong>website.example</strong>
                </div>
                <span className="public-flow-chip">Theo phạm vi</span>
              </div>
              <div className="public-flow-timeline">
                {[
                  ['01', 'Xác nhận phạm vi', 'Rõ website, rõ khung giờ'],
                  ['02', 'Lập lịch kiểm tra', 'Theo ngày, tuần hoặc tháng'],
                  ['03', 'Phân tích kết quả', 'Đánh giá mức độ và ưu tiên'],
                  ['04', 'Khắc phục & xác minh', 'Theo dõi đến khi có kết luận'],
                ].map(([index, title, description]) => (
                  <div className="public-flow-step" key={index}>
                    <span>{index}</span>
                    <div>
                      <strong>{title}</strong>
                      <small>{description}</small>
                    </div>
                    <span className="public-flow-arrow" aria-hidden="true">
                      ↗
                    </span>
                  </div>
                ))}
              </div>
              <div className="public-flow-bottom">
                <span>OWASP ZAP</span>
                <small>Minh họa quy trình · Không phải kết quả quét thực tế</small>
              </div>
            </div>
          </section>
          <div className="public-principles">
            <div className="public-container">
              <span>Phạm vi được phê duyệt</span>
              <span>Lịch quét có kiểm soát</span>
              <span>Phân quyền theo nhiệm vụ</span>
              <span>Lịch sử được ghi nhận</span>
            </div>
          </div>
          <section className="public-section public-container" id="dich-vu">
            <div className="public-section-heading">
              <span className="public-kicker">DỊCH VỤ</span>
              <h2>
                Từ phát hiện rủi ro
                <br />
                đến hành động rõ ràng.
              </h2>
              <p>
                Một quy trình xuyên suốt giúp chủ website và đội ngũ phụ trách cùng theo dõi công
                việc.
              </p>
            </div>
            <div className="public-services">
              {[
                [
                  '01 / KIỂM TRA',
                  'Quét website theo lịch',
                  'Lập kế hoạch kiểm tra định kỳ với OWASP ZAP. Đề xuất thời điểm phù hợp với hiệu lực phạm vi, khung giờ và thời lượng quét.',
                  'Lịch ngày · Tuần · Tháng',
                ],
                [
                  '02 / ĐÁNH GIÁ',
                  'Hiểu và ưu tiên rủi ro',
                  'Tập hợp phát hiện từ báo cáo quét. Đội ngũ ATTT đánh giá mức độ, phân loại và xác định những vấn đề cần xử lý.',
                  'Phát hiện · Đánh giá · Báo cáo',
                ],
                [
                  '03 / THEO DÕI',
                  'Khắc phục có xác minh',
                  'Giao nhiệm vụ, cập nhật tiến độ và bằng chứng. Kiểm tra lại sau khắc phục trước khi kết luận đóng hoặc mở lại phát hiện.',
                  'Phân công · Bằng chứng · Xác minh',
                ],
              ].map(([tag, title, description, foot]) => (
                <article key={tag}>
                  <span>{tag}</span>
                  <h3>{title}</h3>
                  <p>{description}</p>
                  <small>{foot}</small>
                </article>
              ))}
            </div>
          </section>
          <section className="public-process" id="quy-trinh">
            <div className="public-container">
              <div className="public-section-heading">
                <span className="public-kicker">CÁCH BẮT ĐẦU</span>
                <h2>
                  Website của bạn.
                  <br />
                  Quy trình cùng phối hợp.
                </h2>
              </div>
              <ol>
                {[
                  [
                    'Tạo tài khoản chủ tài sản',
                    'Đăng ký và khai báo thông tin website bạn muốn kiểm tra.',
                  ],
                  [
                    'Xác nhận & phê duyệt phạm vi',
                    'Chủ tài sản xác nhận; ATTT phụ trách phê duyệt phạm vi, khung giờ và hiệu lực.',
                  ],
                  [
                    'Thực hiện quét theo kế hoạch',
                    'Đội ngũ phụ trách cấu hình, duyệt hồ sơ và vận hành quét trong thời gian cho phép.',
                  ],
                  [
                    'Theo dõi kết quả & khắc phục',
                    'Xem phát hiện, tiến độ xử lý và kết quả xác minh theo quyền trên tài sản.',
                  ],
                ].map(([title, description], index) => (
                  <li key={title}>
                    <span>0{index + 1}</span>
                    <h3>{title}</h3>
                    <p>{description}</p>
                  </li>
                ))}
              </ol>
            </div>
          </section>
          <section className="public-section public-container public-faq" id="giai-dap">
            <div className="public-section-heading">
              <span className="public-kicker">GIẢI ĐÁP</span>
              <h2>
                Trước khi
                <br />
                bắt đầu.
              </h2>
            </div>
            <div>
              {[
                [
                  'Ai có thể tự đăng ký tài khoản?',
                  'Chủ sở hữu tài sản có thể tự đăng ký để khai báo và theo dõi website của mình. ATTT, người vận hành quét, người khắc phục và kiểm toán viên được quản trị viên tạo tài khoản hoặc cấp quyền theo nhiệm vụ.',
                ],
                [
                  'Đăng nhập dành cho những ai?',
                  'Tất cả người dùng sử dụng chung một trang đăng nhập. Sau khi đăng nhập, hệ thống hiển thị chức năng và dữ liệu theo quyền đã được cấp.',
                ],
                [
                  'Website trên Internet có quét được không?',
                  'Hệ thống hỗ trợ website HTTP/HTTPS trên Internet và mạng nội bộ khi máy quét truy cập được. Cần xác nhận quyền kiểm thử, phê duyệt phạm vi và cấu hình kết nối hoặc đăng nhập nếu website yêu cầu.',
                ],
                [
                  'Đăng ký xong thì website có được quét ngay không?',
                  'Bạn bắt đầu bằng việc khai báo tài sản và xác nhận phạm vi. Việc quét chỉ được thực hiện sau các bước phê duyệt, cấu hình và lập lịch. Kết quả phản ánh phần website đã được kiểm tra, không bảo đảm phát hiện mọi lỗ hổng.',
                ],
              ].map(([question, answer]) => (
                <details key={question}>
                  <summary>{question}</summary>
                  <p>{answer}</p>
                </details>
              ))}
            </div>
          </section>
          <section className="public-container public-start">
            <div>
              <span className="public-kicker">BẮT ĐẦU TỪ WEBSITE CỦA BẠN</span>
              <h2>
                Đưa việc kiểm tra bảo mật
                <br />
                vào kế hoạch định kỳ.
              </h2>
            </div>
            <a className="primary" href={sessionName ? '/app' : '/dang-ky'}>
              {sessionName ? 'Vào không gian làm việc' : 'Tạo tài khoản chủ tài sản'} →
            </a>
          </section>
        </main>
      ) : (
        <main id="public-main" className="public-auth public-container">
          <aside className="public-auth-story">
            <span className="public-kicker">MỘT QUY TRÌNH. CÙNG THEO DÕI.</span>
            <h2>
              Rõ phạm vi.
              <br />
              Đúng nhiệm vụ.
              <br />
              <span>Theo sát kết quả.</span>
            </h2>
            <p>
              Từ khai báo website đến xác minh khắc phục, mỗi bước có người phụ trách và lịch sử xử
              lý.
            </p>
            <ul>
              <li>Quản lý website trong phạm vi của bạn</li>
              <li>Lịch kiểm tra và hồ sơ được phê duyệt</li>
              <li>Kết quả gắn với công việc khắc phục</li>
            </ul>
            <a className="public-text-link" href="/">
              ← Tìm hiểu dịch vụ
            </a>
          </aside>
          <section className="public-auth-card">
            {page === 'register' ? (
              <Registration />
            ) : (
              <>
                <span className="public-kicker">CHÀO MỪNG TRỞ LẠI</span>
                <h1>Đăng nhập.</h1>
                <p className="public-auth-description">
                  Dùng chung cho chủ tài sản, ATTT, người vận hành, người khắc phục và các người
                  dùng đã được cấp tài khoản.
                </p>
                <form
                  className="public-auth-form"
                  onSubmit={(event) => {
                    if (onLogin) void onLogin(event);
                    else event.preventDefault();
                  }}
                >
                  <label className="field">
                    Tên đăng nhập
                    <input name="username" autoComplete="username" required />
                  </label>
                  <label className="field">
                    Mật khẩu
                    <input
                      name="password"
                      type="password"
                      autoComplete="current-password"
                      required
                    />
                  </label>
                  {error && (
                    <p className="error-banner" role="alert">
                      {error}
                    </p>
                  )}
                  <button className="primary" disabled={loading}>
                    {loading ? 'Đang đăng nhập…' : 'Đăng nhập →'}
                  </button>
                </form>
                <p className="public-role-note">
                  Chức năng và dữ liệu được hiển thị theo tài sản, vai trò và nhiệm vụ được giao.
                </p>
                <p className="public-auth-switch">
                  Bạn là chủ website mới? <a href="/dang-ky">Tạo tài khoản</a>
                </p>
              </>
            )}
          </section>
        </main>
      )}
      <footer className="public-footer">
        <div className="public-container">
          <Brand />
          <p>Quản lý quét lỗ hổng website định kỳ.</p>
          <a href="/#giai-dap">Thông tin dịch vụ ↗</a>
        </div>
      </footer>
    </div>
  );
}
