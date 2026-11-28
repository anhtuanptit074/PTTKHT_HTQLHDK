import { date, number, text } from './api';
import type { Row } from './api';
import { assetLabel, scanSources, sourceLabel } from './resourceContext';
import { labels } from './components';

export function RecordIdentity({ row, tab, field }: { row: Row; tab: string; field: string }) {
  if (field === 'planName') {
    const source = scanSources(row)[0] || {};
    return (
      <div className="resource-identity">
        <strong>{text(source, 'planName') || text(row, 'planName')}</strong>
        <small>
          {text(source, 'planCode')} · Kế hoạch v{text(source, 'planVersionNo') || '—'}
        </small>
      </div>
    );
  }
  const title =
    tab === 'workflow-reports'
      ? labels[text(row, 'reportKind')]
      : text(row, 'name') ||
        text(row, 'titleMasked') ||
        text(row, 'findingTitle') ||
        text(row, 'code');
  const code = text(row, 'code') || `#${number(row, 'id')}`;
  return (
    <div className="resource-identity">
      <strong>{title}</strong>
      {title !== code || row.versionNo || row.revisionNo ? (
        <span className="code">
          {title !== code ? code : ''}
          {row.versionNo ? ` · v${row.versionNo}` : ''}
          {row.revisionNo ? ` · hồ sơ v${row.revisionNo}` : ''}
        </span>
      ) : null}
      {tab === 'tickets' && row.findingCode ? (
        <small>Phát hiện {text(row, 'findingCode')}</small>
      ) : null}
    </div>
  );
}

export function AssetIdentity({ row, shared = false }: { row: Row; shared?: boolean }) {
  const sources = scanSources(row);
  const assets = shared
    ? [...new Map(sources.map((source) => [source.assetId, source])).values()]
    : [row];
  return (
    <div className="resource-identity">
      {assets.length ? (
        assets.map((asset) => (
          <div key={number(asset, 'assetId')}>
            <strong>
              {assetLabel(asset) ||
                (asset.assetId ? `Tài sản #${asset.assetId}` : 'Chưa có thông tin tài sản')}
            </strong>
            {asset.assetUrl ? <small>{text(asset, 'assetUrl')}</small> : null}
          </div>
        ))
      ) : (
        <span>
          Cấu hình dùng chung<small>Chưa được dùng trong kế hoạch bạn có quyền xem.</small>
        </span>
      )}
      {shared && assets.length > 0 && <small>Cấu hình có thể dùng cho nhiều tài sản.</small>}
    </div>
  );
}
export function ScopeIdentity({ row }: { row: Row }) {
  const scopes = [
    ...new Map(scanSources(row).map((source) => [source.scopeId, source])).values(),
  ].filter((source) => source.scopeVersionNo);
  const multipleAssets = new Set(scopes.map((scope) => scope.assetId)).size > 1;
  return (
    <div className="resource-identity">
      {scopes.length
        ? scopes.map((scope) => (
            <span key={number(scope, 'scopeId')}>
              {multipleAssets ? `${text(scope, 'assetCode')} · ` : ''}
              Phạm vi v{number(scope, 'scopeVersionNo')} <small>#{number(scope, 'scopeId')}</small>
            </span>
          ))
        : 'Chưa có nguồn quét'}
    </div>
  );
}
export function SourceIdentity({ row }: { row: Row }) {
  const sources = scanSources(row);
  const codes = [
    ...new Set(
      sources.map((source) => text(source, 'runCode') || text(source, 'planCode')).filter(Boolean),
    ),
  ];
  return (
    <div className="resource-identity">
      {row.ticketCode ? <strong>Phiếu {text(row, 'ticketCode')}</strong> : null}
      {row.findingCode ? <small>Phát hiện {text(row, 'findingCode')}</small> : null}
      {codes.slice(0, 2).map((code) => (
        <span className="code" key={code}>
          {code}
        </span>
      ))}
      {codes.length > 2 && <small>+{codes.length - 2} nguồn khác · xem Chi tiết</small>}
      {!codes.length && !row.ticketCode && <span>Chưa có nguồn quét</span>}
    </div>
  );
}
export function ResourceContext({ row, tab }: { row: Row; tab: string }) {
  const sources = scanSources(row);
  return (
    <section className="resource-context" aria-label="Tài sản và nguồn liên kết">
      <h3>
        {tab === 'profiles' ? 'Tài sản đang sử dụng cấu hình' : 'Tài sản và phạm vi liên quan'}
      </h3>
      <AssetIdentity row={row} shared={tab === 'profiles'} />
      {row.findingCode ? (
        <p>
          Phát hiện: <strong>{text(row, 'findingCode')}</strong> · {text(row, 'findingTitle')}
        </p>
      ) : null}
      {row.ticketCode ? (
        <p>
          Phiếu khắc phục: <strong>{text(row, 'ticketCode')}</strong>
        </p>
      ) : null}
      {sources.length > 0 && (
        <details open={sources.length <= 2}>
          <summary>
            Nguồn liên kết ({sources.length}) · phạm vi, kế hoạch, lượt quét và cấu hình
          </summary>
          <ol className="source-list">
            {sources.map((source, index) => (
              <li key={index}>
                {tab === 'profiles' && <strong>{assetLabel(source)}</strong>}
                <p>{sourceLabel(source)}</p>
                <small>
                  {text(source, 'planName')}
                  {source.scheduledFor ? ` · ${date(source.scheduledFor)} (UTC+07)` : ''}
                </small>
              </li>
            ))}
          </ol>
        </details>
      )}
      <small className="muted">
        Phiên bản phạm vi là phiên bản được dùng khi lập kế hoạch; phiên bản cấu hình và hồ sơ được
        quản lý riêng.
      </small>
    </section>
  );
}
