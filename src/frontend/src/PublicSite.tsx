import { useState } from 'react';
import type { FormEvent } from 'react';
import { request } from './api';
import { Icon } from './Icon';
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
      <span className="brand-mark">
        <Icon name="shield" />
      </span>
      <span>
        HTQLHDK<small>QUẢN LÝ BẢO MẬT WEBSITE</small>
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
            <a href="/#dich-vu">Tính năng</a>
            <a href="/#quy-trinh">Cách hoạt động</a>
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
                  Bắt đầu ngay <Icon name="arrow" width="16" height="16" />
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
                <Icon name="shield" width="15" height="15" /> BẢO MẬT WEBSITE, DỄ QUẢN LÝ HƠN
              </span>
              <h1>
                An toàn hơn.
                <br />
                <span>Từ mỗi lần kiểm tra.</span>
              </h1>
              <p>
                Chủ động tìm lỗ hổng, sắp xếp việc cần làm và theo dõi khắc phục. Mọi bước bảo vệ
                website, cùng một nơi quản lý.
              </p>
              <div className="public-hero-actions">
                <a className="primary" href={sessionName ? '/app' : '/dang-ky'}>
                  {sessionName ? 'Vào không gian làm việc' : 'Tạo tài khoản'}
                  <Icon name="arrow" width="18" height="18" />
                </a>
                <a className="public-text-link" href="#quy-trinh">
                  Khám phá quy trình <span aria-hidden="true">↗</span>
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
                <span>Không gian bảo mật</span>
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
                  <span>CHỦ ĐỘNG KIỂM TRA</span>
                  <strong>Mỗi bước đều rõ ràng.</strong>
                  <p>Từ phạm vi được duyệt đến kết quả xác minh.</p>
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
          <div className="public-principles">
            <div className="public-container">
              <span>
                <Icon name="shield" /> Phạm vi được phê duyệt
              </span>
              <span>
                <Icon name="calendar" /> Lịch quét có kiểm soát
              </span>
              <span>
                <Icon name="users" /> Phân quyền rõ ràng
              </span>
              <span>
                <Icon name="clock" /> Lịch sử minh bạch
              </span>
            </div>
          </div>
          <section className="public-section public-container" id="dich-vu">
            <div className="public-section-heading">
              <span className="public-kicker">MỌI THỨ BẠN CẦN</span>
              <h2>Ít thao tác hơn. Nắm rõ hơn.</h2>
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
              ].map(([tag, title, description, foot], index) => (
                <article key={tag}>
                  <div className={`service-icon service-icon-${index}`}>
                    <Icon
                      name={index === 0 ? 'radar' : index === 1 ? 'chart' : 'check'}
                      width="25"
                      height="25"
                    />
                  </div>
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
                <h2>Bắt đầu đơn giản, phối hợp dễ dàng.</h2>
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
              <h2>Bạn cần biết thêm?</h2>
              <p>Một vài giải đáp để bạn yên tâm bắt đầu.</p>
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
              <h2>Sẵn sàng bảo vệ website của bạn?</h2>
              <p>Bắt đầu bằng việc khai báo website. Cùng đội ngũ theo dõi từng bước tiếp theo.</p>
            </div>
            <a className="primary" href={sessionName ? '/app' : '/dang-ky'}>
              {sessionName ? 'Vào không gian làm việc' : 'Tạo tài khoản'}{' '}
              <Icon name="arrow" width="18" height="18" />
            </a>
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
            <div className="auth-assurance">
              <span className="auth-assurance-icon">
                <Icon name="shield" width="30" height="30" />
              </span>
              <div>
                <strong>Phối hợp trong một không gian</strong>
                <p>Rõ phạm vi, rõ người phụ trách, theo sát kết quả.</p>
              </div>
            </div>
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
          <p>Quản lý quét lỗ hổng website định kỳ.</p>
          <a href="/#giai-dap">Thông tin dịch vụ ↗</a>
        </div>
      </footer>
    </div>
  );
}
