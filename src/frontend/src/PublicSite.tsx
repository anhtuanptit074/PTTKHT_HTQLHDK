import { useState } from 'react';
import type { FormEvent } from 'react';
import { request } from './api';
import { Icon } from './Icon';
import { UserGuide } from './UserGuide';
import './public-site.css';

export function entryPage(path: string): 'landing' | 'login' | 'register' | 'workspace' | 'guide' {
  if (path === '/huong-dan' || path === '/huong-dan/') return 'guide';
  if (path === '/dang-nhap') return 'login';
  if (path === '/dang-ky') return 'register';
  if (path === '/app') return 'workspace';
  return 'landing';
}

function Brand() {
  return (
    <a className="public-brand" href="/" aria-label="HTQLHDK — Trang chủ">
      <span className="brand-mark">
        <Icon name="shield" />
      </span>
      <span>
        HTQLHDK<small>QUÉT VÀ KIỂM TRA WEBSITE ĐỊNH KỲ</small>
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
  page: 'landing' | 'login' | 'register' | 'guide';
  onLogin?: (event: FormEvent<HTMLFormElement>) => Promise<void>;
  loading?: boolean;
  error?: string;
  sessionName?: string;
}) {
  const [showPassword, setShowPassword] = useState(false);
  return (
    <div className="public-site">
      <a className="public-skip" href="#public-main">
        Đến nội dung chính
      </a>
      <header className="public-header">
        <div className="public-container public-header-inner">
          <Brand />
          <nav aria-label="Điều hướng dịch vụ">
            <a
              href="/huong-dan"
              className={page === 'guide' ? 'public-nav-link active' : undefined}
              aria-current={page === 'guide' ? 'page' : undefined}
            >
              Hướng dẫn sử dụng
            </a>
            <a href="/#giai-dap">Câu hỏi thường gặp</a>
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
                  Bắt đầu ngay <Icon name="arrow" width="16" height="16" />
                </a>
              </>
            )}
          </div>
        </div>
      </header>
      {page === 'guide' ? (
        <UserGuide sessionName={sessionName} />
      ) : page === 'landing' ? (
        <main id="public-main" className="public-main">
          <section className="public-hero public-container">
            <div className="public-hero-copy">
              <span className="public-kicker">
                <Icon name="calendar" width="15" height="15" /> QUÉT VÀ KIỂM TRA WEBSITE ĐỊNH KỲ
              </span>
              <h1>
                Quét định kỳ.
                <br />
                <span>Theo sát kết quả.</span>
              </h1>
              <p>
                Lên lịch kiểm tra website, xem phát hiện và theo dõi khắc phục sau mỗi lần quét.
              </p>
              <div className="public-hero-actions">
                <a className="primary" href={sessionName ? '/app' : '/dang-ky'}>
                  {sessionName ? 'Vào không gian làm việc' : 'Tạo tài khoản'}
                  <Icon name="arrow" width="18" height="18" />
                </a>
                <a className="public-text-link" href="/huong-dan">
                  Xem hướng dẫn <span aria-hidden="true">↗</span>
                </a>
              </div>
              <p className="public-hero-footnote">
                <Icon name="check" width="15" height="15" /> Dành cho website bạn sở hữu hoặc được
                phép kiểm thử.
              </p>
            </div>
            <div
              className="public-flow-visual"
              aria-label="Minh họa quy trình quản lý quét website"
            >
              <div className="public-flow-top">
                <span className="visual-window-dots" aria-hidden="true">
                  <i />
                  <i />
                  <i />
                </span>
                <span>Kiểm tra website định kỳ</span>
                <Icon name="shield" width="15" height="15" />
              </div>
              <div className="public-flow-domain">
                <span>
                  <Icon name="globe" width="25" height="25" />
                </span>
                <div>
                  <small>WEBSITE MINH HỌA</small>
                  <strong>website.example</strong>
                </div>
                <span className="public-flow-chip">
                  <i /> Trong phạm vi
                </span>
              </div>
              <div className="public-security-overview">
                <div className="security-orbit">
                  <Icon name="shield" width="44" height="44" />
                </div>
                <div>
                  <span>QUÉT THEO KẾ HOẠCH</span>
                  <strong>Theo lịch, theo phạm vi.</strong>
                  <p>Xem kết quả và theo dõi khắc phục sau mỗi lần quét.</p>
                </div>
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
                    <Icon className="public-flow-arrow" name="check" width="16" height="16" />
                  </div>
                ))}
              </div>
              <div className="public-flow-bottom">
                <span>
                  <Icon name="layers" width="14" height="14" /> OWASP ZAP
                </span>
                <small>Không phải kết quả quét thực tế</small>
              </div>
            </div>
          </section>
          <section className="public-process" id="quy-trinh">
            <div className="public-container">
              <div className="public-section-heading">
                <span className="public-kicker">HƯỚNG DẪN SỬ DỤNG</span>
                <h2>Bắt đầu với website của bạn</h2>
                <a className="public-text-link guide-overview-link" href="/huong-dan">
                  Xem hướng dẫn chi tiết <Icon name="arrow" width="16" height="16" />
                </a>
              </div>
              <ol>
                {[
                  [
                    'Đăng ký & khai báo website',
                    'Tạo tài khoản chủ tài sản, đăng nhập và khai báo website bạn quản lý.',
                  ],
                  [
                    'Xác nhận & phê duyệt phạm vi',
                    'Xác nhận website, phạm vi và khung giờ được phép quét; gửi bộ phận ATTT phê duyệt.',
                  ],
                  [
                    'Lập lịch & thực hiện quét',
                    'Đội ngũ phụ trách cấu hình và lên lịch theo ngày, tuần hoặc tháng sau khi được phê duyệt.',
                  ],
                  [
                    'Xem kết quả & theo dõi khắc phục',
                    'Xem phát hiện, cập nhật xử lý và kiểm tra lại trong phạm vi quyền được cấp.',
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
              <span className="public-kicker">HỖ TRỢ</span>
              <h2>Câu hỏi thường gặp</h2>
            </div>
            <div>
              {[
                [
                  'Ai có thể tự đăng ký tài khoản?',
                  'Chủ website có thể tự đăng ký. Các vai trò ATTT, vận hành, khắc phục và kiểm toán do quản trị viên cấp tài khoản hoặc quyền phù hợp.',
                ],
                [
                  'Đăng nhập dành cho những ai?',
                  'Mọi người dùng sử dụng chung trang đăng nhập. Chức năng và dữ liệu hiển thị theo quyền được cấp.',
                ],
                [
                  'Website trên Internet có quét được không?',
                  'Có. Website HTTP/HTTPS cần truy cập được từ máy quét và thuộc phạm vi được phép kiểm thử. Website yêu cầu đăng nhập cần cấu hình kết nối phù hợp.',
                ],
                [
                  'Đăng ký xong thì website có được quét ngay không?',
                  'Chưa. Phạm vi, cấu hình và kế hoạch quét cần được phê duyệt trước. Kết quả phản ánh phần website đã kiểm tra, không bảo đảm phát hiện mọi lỗ hổng.',
                ],
              ].map(([question, answer]) => (
                <details key={question}>
                  <summary>{question}</summary>
                  <p>{answer}</p>
                </details>
              ))}
            </div>
          </section>
        </main>
      ) : (
        <main id="public-main" className="public-auth public-container">
          <aside className="public-auth-story">
            <span className="public-kicker">
              <Icon name="shield" width="16" height="16" /> KHÔNG GIAN BẢO MẬT CỦA BẠN
            </span>
            <h2>
              Mọi việc rõ ràng.
              <br />
              <span>An tâm hơn mỗi ngày.</span>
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
            <a className="public-text-link" href="/huong-dan">
              ← Hướng dẫn sử dụng
            </a>
          </aside>
          <section className="public-auth-card">
            {page === 'register' ? (
              <Registration />
            ) : (
              <>
                <h1>Chào mừng trở lại</h1>
                <p className="public-auth-description">
                  Đăng nhập để tiếp tục quản lý website và công việc của bạn.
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
                    <input
                      name="username"
                      autoComplete="username"
                      placeholder="Nhập tên đăng nhập"
                      required
                    />
                  </label>
                  <div className="field">
                    <label htmlFor="login-password">Mật khẩu</label>
                    <span className="password-input">
                      <input
                        id="login-password"
                        name="password"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="current-password"
                        placeholder="Nhập mật khẩu"
                        required
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                        aria-pressed={showPassword}
                      >
                        {showPassword ? 'Ẩn' : 'Hiện'}
                      </button>
                    </span>
                  </div>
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
                  Dành cho tất cả tài khoản đã được cấp. Chức năng và dữ liệu hiển thị theo vai trò
                  của bạn.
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
          <p>Hệ thống quét lỗ hổng website định kỳ</p>
          <a href="/huong-dan">Hướng dẫn sử dụng ↗</a>
        </div>
      </footer>
    </div>
  );
}
