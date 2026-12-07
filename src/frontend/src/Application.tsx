import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import {
  ApiError,
  date,
  download,
  number,
  page,
  refreshCsrf,
  request,
  requestList,
  text,
} from './api';
import type { Context, Page, Row } from './api';
import { Badge, Dialog, Form, labels, ScopeForm } from './components';
import { creation } from './forms';
import type { FormSpec, Inputs } from './forms';
import { Detail } from './Detail';
import { entryPage, PublicSite } from './PublicSite';
import {
  AssetIdentity,
  RecordIdentity,
  ResourceContext,
  ScopeIdentity,
  SourceIdentity,
} from './ResourceIdentity';
import { arrangeRows, contextualTabs, scopeOptions } from './resourceContext';
import type { ListOrder } from './resourceContext';
import { Icon } from './Icon';
import type { IconName } from './Icon';

type Tab =
  | 'home'
  | 'assets'
  | 'profiles'
  | 'plans'
  | 'runs'
  | 'findings'
  | 'tickets'
  | 'reports'
  | 'audit-logs'
  | 'users'
  | 'access-grants'
  | 'assignments'
  | 'workflow-reports';
type Column = [
  string,
  string,
  ('badge' | 'date' | 'progress' | 'asset' | 'scope' | 'source' | 'identity' | 'user')?,
];
const tabs: { id: Tab; label: string; icon: IconName; description: string }[] = [
  {
    id: 'home',
    label: 'Công việc của tôi',
    icon: 'home',
    description: 'Những việc cần chú ý trong phạm vi bạn phụ trách.',
  },
  {
    id: 'assignments',
    label: 'Phân công tài sản',
    icon: 'assign',
    description: 'ADMIN phân công nhân sự phụ trách sau khi chủ tài sản khai báo.',
  },
  {
    id: 'assets',
    label: 'Tài sản & phạm vi',
    icon: 'globe',
    description: 'Quản lý website và phạm vi quét được phê duyệt.',
  },
  {
    id: 'profiles',
    label: 'Cấu hình quét',
    icon: 'settings',
    description: 'Thiết lập cách OWASP ZAP quét website, quản lý phiên bản và phê duyệt.',
  },
  {
    id: 'plans',
    label: 'Kế hoạch quét',
    icon: 'calendar',
    description: 'Lịch quét định kỳ và yêu cầu xác minh sau khắc phục.',
  },
  {
    id: 'runs',
    label: 'Lần quét & báo cáo',
    icon: 'radar',
    description: 'Theo dõi thực thi và tiếp nhận báo cáo OWASP ZAP.',
  },
  {
    id: 'workflow-reports',
    label: 'Hồ sơ & phê duyệt',
    icon: 'file',
    description: 'Báo cáo phân tích, phương án và bằng chứng khắc phục chờ xét duyệt.',
  },
  {
    id: 'findings',
    label: 'Phát hiện',
    icon: 'finding',
    description: 'Đánh giá mức độ, phân loại và theo dõi phát hiện.',
  },
  {
    id: 'tickets',
    label: 'Khắc phục & xác minh',
    icon: 'check',
    description: 'Phân công, bằng chứng và xác minh khắc phục.',
  },
  {
    id: 'reports',
    label: 'Báo cáo tổng hợp',
    icon: 'chart',
    description: 'Số liệu tổng hợp từ dữ liệu bạn có quyền xem.',
  },
  {
    id: 'audit-logs',
    label: 'Nhật ký',
    icon: 'clock',
    description: 'Lịch sử thao tác và quyết định trong phạm vi được cấp.',
  },
  {
    id: 'users',
    label: 'Người dùng',
    icon: 'users',
    description: 'Quản lý tài khoản người dùng và tài khoản dịch vụ.',
  },
  {
    id: 'access-grants',
    label: 'Phân quyền',
    icon: 'key',
    description: 'Cấp và thu hồi vai trò theo từng tài sản.',
  },
];
const navigationGroups: { label: string; items: Tab[] }[] = [
  { label: 'Không gian làm việc', items: ['home'] },
  { label: 'Quản lý kiểm tra', items: ['assets', 'profiles', 'plans', 'runs'] },
  { label: 'Theo dõi & xử lý', items: ['findings', 'tickets', 'workflow-reports', 'reports'] },
  { label: 'Quản trị', items: ['assignments', 'users', 'access-grants', 'audit-logs'] },
];
const columns: Partial<Record<Tab, Column[]>> = {
  assignments: [
    ['code', 'Mã tài sản'],
    ['name', 'Website'],
    ['status', 'Trạng thái', 'badge'],
  ],
  'workflow-reports': [
    ['reportKind', 'Hồ sơ / phiên bản hồ sơ', 'identity'],
    ['assetName', 'Tài sản / website', 'asset'],
    ['scopeVersionNo', 'Phiên bản phạm vi', 'scope'],
    ['sources', 'Lượt quét / phiếu nguồn', 'source'],
    ['status', 'Trạng thái', 'badge'],
    ['submittedAt', 'Ngày gửi', 'date'],
  ],
  assets: [
    ['code', 'Mã tài sản'],
    ['name', 'Website'],
    ['environment', 'Môi trường'],
    ['criticality', 'Quan trọng'],
    ['status', 'Trạng thái', 'badge'],
  ],
  profiles: [
    ['code', 'Cấu hình / phiên bản cấu hình', 'identity'],
    ['assetName', 'Được dùng cho tài sản', 'asset'],
    ['scopeVersionNo', 'Phạm vi trong kế hoạch', 'scope'],
    ['reportFormat', 'Định dạng'],
    ['status', 'Trạng thái', 'badge'],
  ],
  plans: [
    ['code', 'Kế hoạch / phiên bản kế hoạch', 'identity'],
    ['assetName', 'Tài sản / website', 'asset'],
    ['scopeVersionNo', 'Phiên bản phạm vi', 'scope'],
    ['planKind', 'Loại', 'badge'],
    ['nextDueAt', 'Kỳ tiếp theo · UTC+07', 'date'],
    ['status', 'Trạng thái', 'badge'],
  ],
  runs: [
    ['code', 'Lần quét', 'identity'],
    ['assetName', 'Tài sản / website', 'asset'],
    ['scopeVersionNo', 'Phiên bản phạm vi', 'scope'],
    ['planName', 'Kế hoạch', 'identity'],
    ['scheduledFor', 'Thời điểm · UTC+07', 'date'],
    ['scanStatus', 'Thực thi', 'badge'],
    ['reportStatus', 'Báo cáo', 'badge'],
  ],
  findings: [
    ['code', 'Phát hiện', 'identity'],
    ['assetName', 'Tài sản / website', 'asset'],
    ['scopeVersionNo', 'Các phạm vi ghi nhận', 'scope'],
    ['sources', 'Lượt quét nguồn', 'source'],
    ['sourceSeverity', 'Source Risk', 'badge'],
    ['finalSeverity', 'Final Severity', 'badge'],
    ['status', 'Trạng thái', 'badge'],
  ],
  tickets: [
    ['code', 'Phiếu khắc phục / phát hiện', 'identity'],
    ['assetName', 'Tài sản / website', 'asset'],
    ['scopeVersionNo', 'Các phạm vi ghi nhận', 'scope'],
    ['sources', 'Lượt quét nguồn', 'source'],
    ['assigneeId', 'Người khắc phục', 'user'],
    ['dueAt', 'Hạn xử lý · UTC+07', 'date'],
    ['progressPercent', 'Tiến độ', 'progress'],
    ['status', 'Trạng thái', 'badge'],
  ],
  'audit-logs': [
    ['occurredAt', 'Thời điểm · UTC+07', 'date'],
    ['actorId', 'Người thực hiện'],
    ['action', 'Thao tác'],
    ['objectType', 'Đối tượng'],
    ['objectId', 'Mã'],
    ['outcome', 'Kết quả', 'badge'],
  ],
  users: [
    ['username', 'Tên đăng nhập'],
    ['displayName', 'Họ tên'],
    ['accountKind', 'Loại', 'badge'],
    ['isActive', 'Đang sử dụng'],
  ],
  'access-grants': [
    ['displayName', 'Người dùng'],
    ['roleCode', 'Vai trò', 'badge'],
    ['assetName', 'Tài sản'],
    ['grantedAt', 'Ngày cấp · UTC+07', 'date'],
    ['revokedAt', 'Ngày thu hồi', 'date'],
  ],
};

export function Application() {
  const entry = entryPage(window.location.pathname);
  const [context, setContext] = useState<Context | null>(null);
  const [checking, setChecking] = useState(true);
  const [tab, setTab] = useState<Tab>('home');
  const [data, setData] = useState<Row>({});
  const [users, setUsers] = useState<Row[]>([]);
  const [profiles, setProfiles] = useState<Row[]>([]);
  const [scopes, setScopes] = useState<Row[]>([]);
  const [grantAssets, setGrantAssets] = useState<Row[]>([]);
  const [selected, setSelected] = useState<Row | null>(null);
  const [form, setForm] = useState<FormSpec | null>(null);
  const [scopeForm, setScopeForm] = useState<{ asset: Row; scope?: Row } | null>(null);
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [listPage, setListPage] = useState(0);
  const [assetFilter, setAssetFilter] = useState('');
  const [scopeFilter, setScopeFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [listOrder, setListOrder] = useState<ListOrder>('newest');
  const [menuOpen, setMenuOpen] = useState(false);
  const [compactNavigation, setCompactNavigation] = useState(
    () => window.matchMedia('(max-width: 860px)').matches,
  );
  const menuButton = useRef<HTMLButtonElement>(null);
  const sidebar = useRef<HTMLElement>(null);
  useEffect(() => {
    const media = window.matchMedia('(max-width: 860px)');
    const update = (event: MediaQueryListEvent) => {
      setCompactNavigation(event.matches);
      if (!event.matches) setMenuOpen(false);
    };
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  useEffect(() => {
    if (!menuOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    sidebar.current?.querySelector<HTMLButtonElement>('button')?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false);
      if (event.key === 'Tab') {
        const buttons =
          sidebar.current?.querySelectorAll<HTMLButtonElement>('button:not([disabled])');
        if (!buttons?.length) return;
        const first = buttons[0];
        const last = buttons[buttons.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        }
        if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    const onResize = () => {
      if (window.innerWidth > 860) setMenuOpen(false);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', onResize);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onResize);
      menuButton.current?.focus();
    };
  }, [menuOpen]);
  const has = (role: string) => Boolean(context?.grants.some((g) => g.role === role));
  const eligible = has('SECURITY') || has('SCAN_OPERATOR');
  const reload = () => {
    setSelected(null);
    setForm(null);
    setScopeForm(null);
    setNotice('Đã lưu thành công.');
    setRefresh((r) => r + 1);
  };

  useEffect(() => {
    request<Context>('context')
      .then((result) => {
        if (['/dang-nhap', '/dang-ky'].includes(window.location.pathname))
          window.history.replaceState(null, '', '/app');
        setContext(result);
        if (result.isAdmin && !result.assets.items.length) setTab('users');
      })
      .catch((caught: unknown) => {
        if (!(caught instanceof ApiError && caught.status === 401))
          setError(caught instanceof Error ? caught.message : 'Không thể kết nối.');
      })
      .finally(() => setChecking(false));
  }, []);
  useEffect(() => {
    if (!context) return;
    let active = true;
    request<Page>('users')
      .then((result) => {
        if (active) setUsers(result.items);
      })
      .catch(() => {});
    request<Context>('context')
      .then(async (result) => {
        if (!active) return;
        setContext(result);
        const loaded = await Promise.allSettled(
          result.assets.items.map((asset) => request<Row>(`assets/${number(asset, 'id')}`)),
        );
        if (active)
          setScopes(
            loaded.flatMap((value) =>
              value.status === 'fulfilled' ? (value.value.scopes as Row[]) || [] : [],
            ),
          );
      })
      .catch(() => {});
    if (eligible)
      request<Page>('profiles')
        .then((result) => {
          if (active) setProfiles(result.items);
        })
        .catch(() => {});
    if (context.isAdmin)
      request<Page>('access-assets')
        .then((result) => {
          if (active) setGrantAssets(result.items);
        })
        .catch(() => {});
    return () => {
      active = false;
    };
  }, [context?.userId, context?.isAdmin, refresh, eligible]);
  useEffect(() => {
    if (!context) return;
    let active = true;
    setLoading(true);
    setError('');
    (tab === 'home' || tab === 'reports'
      ? request<Row>(tab === 'home' ? 'notifications' : 'reports')
      : requestList(tab === 'assignments' ? 'access-assets' : tab)
    )
      .then((result) => {
        if (active) setData(result);
      })
      .catch((caught: unknown) => {
        if (!active) return;
        if (caught instanceof ApiError && caught.status === 401) setContext(null);
        else setError(caught instanceof Error ? caught.message : 'Không tải được dữ liệu.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [context?.userId, tab, refresh]);
  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setError('');
    const values = new FormData(event.currentTarget);
    try {
      await refreshCsrf();
      await request('auth/login', 'POST', {
        username: values.get('username'),
        password: values.get('password'),
      });
      await refreshCsrf();
      const result = await request<Context>('context');
      window.history.replaceState(null, '', '/app');
      setContext(result);
      setTab(result.isAdmin && !result.assets.items.length ? 'users' : 'home');
      setRefresh((r) => r + 1);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Đăng nhập thất bại.');
    } finally {
      setLoading(false);
    }
  }
  async function logout() {
    await request('auth/logout', 'POST');
    window.history.replaceState(null, '', '/');
    setContext(null);
    setSelected(null);
    setForm(null);
    setScopeForm(null);
    setData({});
    setUsers([]);
    setProfiles([]);
    setScopes([]);
    setGrantAssets([]);
    setAssetFilter('');
    setScopeFilter('');
    setStatusFilter('');
    setSearch('');
    setListPage(0);
    setError('');
    setNotice('');
    setTab('home');
    await refreshCsrf();
  }
  async function open(row: Row, target: Tab = tab) {
    setError('');
    try {
      setSelected(
        ['assets', 'findings', 'tickets', 'runs', 'workflow-reports'].includes(target)
          ? await request<Row>(`${target}/${number(row, 'id')}`)
          : row,
      );
      if (target !== tab) setTab(target);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Không tải được chi tiết.');
    }
  }
  const info = tabs.find((item) => item.id === tab)!;
  const visible = tabs.filter((item) =>
    ['users', 'access-grants', 'assignments'].includes(item.id)
      ? context?.isAdmin
      : item.id === 'profiles'
        ? eligible
        : item.id === 'audit-logs'
          ? context?.isAdmin || has('SECURITY') || has('AUDITOR')
          : !context?.isAdmin || Boolean(context.assets.items.length),
  );
  const inputs: Inputs | null = context
    ? { context, users, profiles, scopes, assets: grantAssets }
    : null;
  const contextual = contextualTabs.includes(tab);
  const allRows = page(data);
  const rows = arrangeRows(allRows, {
    search,
    assetId: contextual ? assetFilter : '',
    scopeId: contextual ? scopeFilter : '',
    status: statusFilter,
    order: listOrder,
  });
  const pageSize = 25;
  const currentPage = Math.min(listPage, Math.max(0, Math.ceil(rows.length / pageSize) - 1));
  const shownRows = rows.slice(currentPage * pageSize, (currentPage + 1) * pageSize);
  const filterAssets = [
    ...new Map([
      ...(context?.assets.items || []).map(
        (asset) =>
          [number(asset, 'id'), `${text(asset, 'code')} · ${text(asset, 'name')}`] as const,
      ),
      ...allRows.flatMap((row) =>
        (Array.isArray(row.scanSources) ? (row.scanSources as Row[]) : []).map(
          (source) =>
            [
              number(source, 'assetId'),
              `${text(source, 'assetCode')} · ${text(source, 'assetName')}`,
            ] as const,
        ),
      ),
    ]).entries(),
  ].sort((a, b) => a[1].localeCompare(b[1], 'vi', { numeric: true }));
  const statuses = [
    ...new Set(
      allRows
        .flatMap((row) => [row.status, row.scanStatus, row.reportStatus])
        .filter(Boolean)
        .map(String),
    ),
  ];
  const canCreate =
    tab === 'assets' ||
    (tab === 'plans' && has('SCAN_OPERATOR')) ||
    (tab === 'profiles' && has('SCAN_OPERATOR')) ||
    (['users', 'access-grants'].includes(tab) && context?.isAdmin);
  if (entry === 'landing' || entry === 'guide')
    return <PublicSite page={entry} sessionName={context?.displayName} />;
  if (checking) return <div className="loading-screen">Đang kết nối hệ thống…</div>;
  if (!context)
    return (
      <PublicSite
        page={entry === 'workspace' ? 'login' : entry}
        onLogin={login}
        loading={loading}
        error={error}
      />
    );
  return (
    <div className={`app-layout${menuOpen ? ' menu-open' : ''}`}>
      {menuOpen && (
        <button
          className="sidebar-overlay"
          onClick={() => setMenuOpen(false)}
          aria-label="Đóng điều hướng"
          tabIndex={-1}
        />
      )}
      <aside
        className="sidebar"
        id="workspace-navigation"
        ref={sidebar}
        inert={compactNavigation && !menuOpen}
        role={compactNavigation ? 'dialog' : undefined}
        aria-modal={compactNavigation && menuOpen ? true : undefined}
        aria-label="Điều hướng không gian làm việc"
      >
        <div className="brand">
          <span className="brand-mark">
            <Icon name="shield" />
          </span>
          <div>
            HTQLHDK<small>QUẢN LÝ BẢO MẬT</small>
          </div>
          <button
            className="mobile-close"
            onClick={() => setMenuOpen(false)}
            aria-label="Đóng menu"
          >
            <Icon name="close" />
          </button>
        </div>
        <nav aria-label="Điều hướng chính">
          {navigationGroups.map((group) => {
            const items = group.items.flatMap((id) => visible.filter((item) => item.id === id));
            return (
              items.length > 0 && (
                <div className="nav-group" key={group.label}>
                  <p className="workspace-label">{group.label}</p>
                  {items.map((item) => (
                    <button
                      key={item.id}
                      className={tab === item.id ? 'nav-item active' : 'nav-item'}
                      aria-current={tab === item.id ? 'page' : undefined}
                      onClick={() => {
                        setMenuOpen(false);
                        setTab(item.id);
                        setListPage(0);
                        setStatusFilter('');
                        setScopeFilter('');
                        setSearch('');
                        setSelected(null);
                        setNotice('');
                      }}
                    >
                      <Icon name={item.icon} width="19" height="19" />
                      <span className="nav-label">{item.label}</span>
                    </button>
                  ))}
                </div>
              )
            );
          })}
        </nav>
        <div className="sidebar-bottom">
          <span className="online-dot" /> Phiên làm việc được bảo vệ
          <small>Quyền theo phạm vi · UTC+07</small>
        </div>
      </aside>
      <div className="main-shell">
        <header className="topbar">
          <button
            className="mobile-menu-toggle"
            ref={menuButton}
            aria-label="Mở điều hướng"
            aria-expanded={menuOpen}
            aria-controls="workspace-navigation"
            onClick={() => setMenuOpen(true)}
          >
            <Icon name="menu" />
          </button>
          <div className="breadcrumb">
            Không gian làm việc <span>/</span> <strong>{info.label}</strong>
          </div>
          <div className="user-menu">
            <span className="avatar">{context.displayName.charAt(0)}</span>
            <div>
              {context.displayName}
              <small>
                {context.isAdmin
                  ? labels.ADMIN
                  : has('SECURITY')
                    ? labels.SECURITY
                    : has('SCAN_OPERATOR')
                      ? labels.SCAN_OPERATOR
                      : has('REMEDIATOR')
                        ? labels.REMEDIATOR
                        : has('AUDITOR')
                          ? labels.AUDITOR
                          : 'Chủ tài sản'}
              </small>
            </div>
            <button className="text-button" onClick={() => void logout()}>
              <Icon name="logout" width="16" height="16" /> Đăng xuất
            </button>
          </div>
        </header>
        <main>
          <div className="page-heading">
            <div>
              <span className="eyebrow">VẬN HÀNH BẢO MẬT WEBSITE</span>
              <h1>{info.label}</h1>
              <p>{info.description}</p>
            </div>
            <div className="actions">
              <button
                className="secondary"
                onClick={() => {
                  setNotice('');
                  setRefresh((r) => r + 1);
                }}
              >
                <Icon name="refresh" width="16" height="16" /> Làm mới
              </button>
              {canCreate && (
                <button className="primary" onClick={() => setForm(creation(tab, inputs!))}>
                  +{' '}
                  {tab === 'assets'
                    ? 'Khai báo tài sản'
                    : tab === 'plans'
                      ? 'Tạo kế hoạch'
                      : tab === 'profiles'
                        ? 'Tạo cấu hình quét'
                        : tab === 'users'
                          ? 'Tạo tài khoản'
                          : 'Cấp quyền'}
                </button>
              )}
            </div>
          </div>
          {notice && (
            <div className="success-banner" role="status">
              ✓ {notice}
            </div>
          )}
          {error && (
            <div className="error-banner" role="alert">
              {error}
            </div>
          )}
          {loading ? (
            <div className="panel empty-state">Đang tải dữ liệu…</div>
          ) : tab === 'home' ? (
            <>
              <div className="welcome-panel">
                <div>
                  <span className="eyebrow">CÔNG VIỆC HÔM NAY</span>
                  <h2>Xin chào, {context.displayName}.</h2>
                  <p>Ưu tiên những phát hiện quan trọng và công việc đến hạn.</p>
                </div>
                <div className="welcome-symbol">
                  <Icon name="shield" width="58" height="58" />
                </div>
              </div>
              {!context.grants.length && !context.assets.items.length && (
                <section className="owner-onboarding">
                  <h3>Bắt đầu với website đầu tiên của bạn</h3>
                  <p>
                    Khai báo website, tạo và xác nhận phạm vi; ADMIN sẽ phân công nhân sự phụ trách.
                    Việc quét chỉ bắt đầu sau khi phạm vi, cấu hình quét và kế hoạch được phê duyệt.
                  </p>
                  <button
                    className="primary"
                    onClick={() => {
                      setTab('assets');
                      setForm(creation('assets', inputs!));
                    }}
                  >
                    Khai báo website →
                  </button>
                </section>
              )}
              <div className="stat-grid">
                {[
                  ['Tài sản trong phạm vi', context.assets.items.length, 'assets'],
                  ['Phát hiện cần chú ý', page(data.urgentFindings).length, 'findings'],
                  ['Phiếu quá hạn', page(data.overdueTickets).length, 'tickets'],
                  ['Lần quét gặp lỗi', page(data.failedRuns).length, 'runs'],
                ].map(([label, count, target], index) => (
                  <button
                    className={`stat-card stat-card-${index}`}
                    key={String(label)}
                    onClick={() => setTab(target as Tab)}
                  >
                    <span className="stat-title">
                      {label}
                      <span className="stat-icon">
                        <Icon
                          name={
                            index === 0
                              ? 'globe'
                              : index === 1
                                ? 'finding'
                                : index === 2
                                  ? 'clock'
                                  : 'radar'
                          }
                        />
                      </span>
                    </span>
                    <strong>{count}</strong>
                    <small>Xem chi tiết ↗</small>
                  </button>
                ))}
              </div>
              <div className="work-grid">
                {[
                  ['urgentFindings', 'Phát hiện ưu tiên', 'findings'],
                  ['overdueTickets', 'Khắc phục quá hạn', 'tickets'],
                  ['failedRuns', 'Lần quét cần kiểm tra', 'runs'],
                  ['pendingPlans', 'Kế hoạch chờ phê duyệt', 'plans'],
                  ['pendingReports', 'Hồ sơ chờ phê duyệt', 'workflow-reports'],
                ].map(([key, title, target]) => (
                  <section className="panel" key={key}>
                    <div className="panel-heading">
                      <h3>{title}</h3>
                      <span className="count">{page(data[key]).length}</span>
                    </div>
                    {page(data[key]).length ? (
                      page(data[key]).map((row) => (
                        <button
                          className="work-item"
                          key={number(row, 'id')}
                          onClick={() => void open(row, target as Tab)}
                        >
                          <span>
                            <strong>
                              {text(row, 'titleMasked') ||
                                text(row, 'code') ||
                                `${labels[text(row, 'reportKind')] || 'Hồ sơ'} #${number(row, 'id')}`}
                            </strong>
                            <small>
                              {text(row, 'assetCode')} · {text(row, 'assetName')}{' '}
                              {row.dueAt || row.scheduledFor
                                ? ` · ${date(row.dueAt || row.scheduledFor)}`
                                : ''}
                            </small>
                          </span>
                          <Badge value={row.finalSeverity || row.scanStatus || row.status} />
                        </button>
                      ))
                    ) : (
                      <div className="empty-inline">
                        <span>✓</span>Không có công việc cần chú ý.
                      </div>
                    )}
                  </section>
                ))}
              </div>
            </>
          ) : tab === 'reports' ? (
            <>
              <div className="report-actions">
                <p className="muted">Dữ liệu đã che, chỉ bao gồm phạm vi bạn được phép truy cập.</p>
                <button
                  className="primary"
                  onClick={() =>
                    void download('reports/export', 'bao-cao-phat-hien.csv').catch((e: unknown) =>
                      setError(e instanceof Error ? e.message : 'Không tải được báo cáo.'),
                    )
                  }
                >
                  ↓ Xuất CSV
                </button>
              </div>
              <div className="work-grid">
                {[
                  ['byStatus', 'Theo trạng thái', 'status'],
                  ['bySeverity', 'Theo mức độ cuối cùng', 'severity'],
                ].map(([key, title, label]) => (
                  <section className="panel" key={key}>
                    <div className="panel-heading">
                      <h3>{title}</h3>
                    </div>
                    {page(data[key]).length ? (
                      page(data[key]).map((row) => (
                        <div className="summary-row" key={text(row, label)}>
                          <Badge value={row[label]} />
                          <div className="bar-track">
                            <progress
                              aria-label={`${title}: ${number(row, 'count')}`}
                              value={number(row, 'count')}
                              max={Math.max(...page(data[key]).map((r) => number(r, 'count')), 1)}
                            />
                          </div>
                          <strong>{number(row, 'count')}</strong>
                        </div>
                      ))
                    ) : (
                      <div className="empty-inline">Chưa có dữ liệu trong phạm vi của bạn.</div>
                    )}
                  </section>
                ))}
              </div>
            </>
          ) : (
            <section className="panel table-panel">
              <div className="table-toolbar">
                <div>
                  <h3>{info.label}</h3>
                  <span className="count">{rows.length}</span>
                </div>
                <input
                  className="search-input"
                  aria-label="Tìm kiếm trong danh sách"
                  placeholder="Tìm theo mã, tên hoặc trạng thái…"
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setListPage(0);
                  }}
                />
              </div>
              <div className="list-filters">
                {contextual && (
                  <>
                    <label>
                      Tài sản / website
                      <select
                        aria-label="Lọc theo tài sản"
                        value={assetFilter}
                        onChange={(event) => {
                          setAssetFilter(event.target.value);
                          setScopeFilter('');
                          setListPage(0);
                        }}
                      >
                        <option value="">Tất cả tài sản</option>
                        {filterAssets.map(([id, label]) => (
                          <option key={id} value={id}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Phiên bản phạm vi
                      <select
                        aria-label="Lọc theo phiên bản phạm vi"
                        value={scopeFilter}
                        onChange={(event) => {
                          setScopeFilter(event.target.value);
                          setListPage(0);
                        }}
                      >
                        <option value="">Tất cả phiên bản phạm vi</option>
                        {scopeOptions(allRows, assetFilter).map((option) => (
                          <option key={option.value} value={option.value}>
                            {option.label}
                          </option>
                        ))}
                      </select>
                    </label>
                  </>
                )}
                {statuses.length > 0 && (
                  <label>
                    Trạng thái
                    <select
                      aria-label="Lọc theo trạng thái"
                      value={statusFilter}
                      onChange={(event) => {
                        setStatusFilter(event.target.value);
                        setListPage(0);
                      }}
                    >
                      <option value="">Tất cả trạng thái</option>
                      {statuses.map((status) => (
                        <option key={status} value={status}>
                          {labels[status] || status}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <label>
                  Sắp xếp
                  <select
                    aria-label="Sắp xếp danh sách"
                    value={listOrder}
                    onChange={(event) => {
                      setListOrder(event.target.value as ListOrder);
                      setListPage(0);
                    }}
                  >
                    <option value="newest">Mới tạo trước</option>
                    <option value="oldest">Cũ trước</option>
                    {contextual && <option value="asset">Theo mã tài sản, mới trước</option>}
                  </select>
                </label>
                {(search || assetFilter || scopeFilter || statusFilter) && (
                  <button
                    className="text-button"
                    onClick={() => {
                      setSearch('');
                      setAssetFilter('');
                      setScopeFilter('');
                      setStatusFilter('');
                      setListPage(0);
                    }}
                  >
                    Xóa bộ lọc
                  </button>
                )}
              </div>
              {contextual && (
                <p className="list-hint">
                  Tài sản được nhận diện bằng mã và URL. “Phạm vi v…” là phiên bản phạm vi quét; cấu
                  hình và hồ sơ có phiên bản riêng.
                  {tab === 'profiles'
                    ? ' Cấu hình dùng chung có thể được nhiều kế hoạch sử dụng.'
                    : ''}
                </p>
              )}
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      {columns[tab]?.map(([key, label]) => (
                        <th key={key}>{label}</th>
                      ))}
                      <th aria-label="Thao tác" />
                    </tr>
                  </thead>
                  <tbody>
                    {shownRows.map((row) => (
                      <tr key={number(row, 'id')}>
                        {columns[tab]?.map(([key, , kind]) => (
                          <td key={key}>
                            {kind === 'asset' ? (
                              <AssetIdentity row={row} shared={tab === 'profiles'} />
                            ) : kind === 'scope' ? (
                              <ScopeIdentity row={row} />
                            ) : kind === 'source' ? (
                              <SourceIdentity row={row} />
                            ) : kind === 'identity' ? (
                              <RecordIdentity row={row} tab={tab} field={key} />
                            ) : kind === 'user' ? (
                              text(
                                users.find((user) => number(user, 'id') === number(row, key)) || {},
                                'displayName',
                              ) || `#${number(row, key)}`
                            ) : kind === 'badge' ? (
                              <Badge value={row[key]} />
                            ) : kind === 'date' ? (
                              date(row[key])
                            ) : kind === 'progress' ? (
                              <div className="progress">
                                <progress
                                  aria-label="Tiến độ khắc phục"
                                  value={number(row, key)}
                                  max={100}
                                />
                                <small>{number(row, key)}%</small>
                              </div>
                            ) : key === 'isActive' ? (
                              row[key] ? (
                                'Có'
                              ) : (
                                'Đã khóa'
                              )
                            ) : (
                              <span className={key === 'code' ? 'code' : ''}>
                                {text(row, key) || '—'}
                              </span>
                            )}
                          </td>
                        ))}
                        <td>
                          <button className="row-action" onClick={() => void open(row)}>
                            Chi tiết ↗
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {!rows.length && (
                <div className="empty-state">
                  <span>◈</span>
                  <h3>{allRows.length ? 'Không có kết quả phù hợp' : 'Chưa có dữ liệu'}</h3>
                  <p>
                    {allRows.length
                      ? 'Thử thay đổi nội dung tìm kiếm hoặc xóa bộ lọc.'
                      : 'Dữ liệu sẽ xuất hiện khi được tạo hoặc cấp quyền trong phạm vi của bạn.'}
                  </p>
                </div>
              )}
              <div className="table-footer">
                <span>
                  {rows.length
                    ? `${currentPage * pageSize + 1}–${Math.min((currentPage + 1) * pageSize, rows.length)} / ${rows.length}`
                    : '0'}{' '}
                  kết quả · Chỉ gồm dữ liệu bạn có quyền xem.
                </span>
                <div>
                  {currentPage > 0 && (
                    <button className="text-button" onClick={() => setListPage(currentPage - 1)}>
                      ← Trang trước
                    </button>
                  )}
                  {(currentPage + 1) * pageSize < rows.length && (
                    <button className="text-button" onClick={() => setListPage(currentPage + 1)}>
                      Trang tiếp →
                    </button>
                  )}
                </div>
              </div>
            </section>
          )}
        </main>
        <footer className="app-footer">
          HTQLHDK <span>Phạm vi quét được duyệt · Dữ liệu nhạy cảm được bảo vệ</span>
          <a href="/huong-dan">Hướng dẫn sử dụng</a>
        </footer>
      </div>
      {selected && (
        <Dialog
          title={
            text(selected, 'name') ||
            text(selected, 'titleMasked') ||
            text(selected, 'displayName') ||
            text(selected, 'code') ||
            'Chi tiết'
          }
          onClose={() => setSelected(null)}
        >
          <Detail
            tab={tab}
            row={selected}
            inputs={inputs!}
            setForm={(spec) => setForm({ ...spec, contextRow: selected, contextTab: tab })}
            setScopeForm={setScopeForm}
            reload={reload}
            openRun={(row) => void open(row, 'runs')}
          />
        </Dialog>
      )}
      {form && (
        <Dialog title={form.title} onClose={() => setForm(null)}>
          {form.contextRow && contextualTabs.includes(form.contextTab || '') && (
            <ResourceContext row={form.contextRow} tab={form.contextTab!} />
          )}
          <Form
            key={form.path}
            fields={form.fields}
            schedule={form.schedule}
            onSubmit={async (body) => {
              if (form.method === 'GET') {
                await download(
                  form.path,
                  form.path.endsWith('/evidence')
                    ? `${text(form.contextRow || {}, 'assetCode')}-${text(form.contextRow || {}, 'code')}-bang-chung.bin`
                    : `${text(form.contextRow || {}, 'assetCode')}-${text(form.contextRow || {}, 'code')}-zap-report`,
                  String(body.reason),
                );
                setForm(null);
              } else {
                await request(
                  form.path,
                  form.method || 'POST',
                  { ...form.defaults, ...body },
                  form.version,
                );
                reload();
              }
            }}
          />
        </Dialog>
      )}
      {scopeForm && (
        <Dialog
          title={scopeForm.scope ? 'Sửa phạm vi nháp' : 'Tạo phiên bản phạm vi'}
          onClose={() => setScopeForm(null)}
        >
          <ScopeForm
            asset={scopeForm.asset}
            scope={scopeForm.scope}
            onSubmit={async (body) => {
              await request(
                `assets/${number(scopeForm.asset, 'id')}/scopes${scopeForm.scope ? `/${number(scopeForm.scope, 'id')}` : ''}`,
                scopeForm.scope ? 'PUT' : 'POST',
                body,
                scopeForm.scope ? number(scopeForm.scope, 'version') : undefined,
              );
              reload();
            }}
          />
        </Dialog>
      )}
    </div>
  );
}
