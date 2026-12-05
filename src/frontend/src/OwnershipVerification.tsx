import { useEffect, useRef, useState } from 'react';
import { date, request } from './api';
import type { Row } from './api';
import './ownership-verification.css';

const statusNames: Record<string, string> = {
  Unverified: 'Chưa xác minh',
  Challenge: 'Chờ đặt mã xác minh',
  Pending: 'Chờ máy quét kiểm tra',
  Checking: 'Đang kiểm tra',
  Verified: 'Đã xác minh',
  Failed: 'Chưa xác minh thành công',
  Expired: 'Đã hết hiệu lực',
};

export function OwnershipVerification({
  assetId,
  reload,
}: {
  assetId: number;
  reload: () => void;
}) {
  const [proof, setProof] = useState<Row>();
  const [method, setMethod] = useState('File');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const previous = useRef('');
  const status = String(proof?.status || '');
  const pending = status === 'Pending' || status === 'Checking';

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const next = await request<Row>(`assets/${assetId}/ownership`);
        if (cancelled) return;
        setProof(next);
        setError('');
        if (!previous.current && (next.method === 'File' || next.method === 'DnsTxt'))
          setMethod(next.method);
        if (previous.current && previous.current !== 'Verified' && next.status === 'Verified')
          reload();
        previous.current = String(next.status);
      } catch (caught) {
        if (!cancelled)
          setError(caught instanceof Error ? caught.message : 'Chưa tải được thông tin xác minh.');
      }
    }
    void load();
    const timer = pending ? window.setInterval(() => void load(), 3000) : undefined;
    return () => {
      cancelled = true;
      if (timer) window.clearInterval(timer);
    };
  }, [assetId, pending, reload]);

  async function act(action: 'challenge' | 'check') {
    if (!proof) return;
    setBusy(true);
    setError('');
    try {
      const next = await request<Row>(
        `assets/${assetId}/ownership/${action}`,
        'POST',
        action === 'challenge' ? { method } : {},
        Number(proof.version),
      );
      previous.current = String(proof.status);
      setProof(next);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Chưa thực hiện được xác minh.');
      try {
        setProof(await request<Row>(`assets/${assetId}/ownership`));
      } catch {
        /* Keep the current instructions available. */
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="ownership-panel" aria-labelledby={`ownership-title-${assetId}`}>
      <div className="ownership-heading">
        <h3 id={`ownership-title-${assetId}`}>Xác minh quyền kiểm soát website</h3>
        <span className={status === 'Verified' ? 'ownership-status verified' : 'ownership-status'}>
          {statusNames[status] || 'Đang tải…'}
        </span>
      </div>
      <p>
        Website phải được xác minh trước khi duyệt kế hoạch hoặc bắt đầu quét. Việc xác nhận phạm vi
        vẫn được thực hiện riêng.
      </p>
      {Boolean(proof?.validUntil) && status === 'Verified' && (
        <p className="ownership-success">
          Có hiệu lực đến {date(proof?.validUntil)}. Đổi URL hoặc chủ tài sản sẽ hủy kết quả xác
          minh.
        </p>
      )}
      {Boolean(proof?.message) && (
        <p role="status" aria-live="polite">
          {String(proof?.message)}
        </p>
      )}
      {error && (
        <p className="error-banner" role="alert">
          {error}
        </p>
      )}
      {proof?.canManage ? (
        <>
          <div className="ownership-actions">
            <label htmlFor={`ownership-method-${assetId}`}>
              Phương thức
              <select
                id={`ownership-method-${assetId}`}
                value={method}
                onChange={(event) => setMethod(event.target.value)}
                disabled={busy || pending}
              >
                <option value="File">File xác minh trên website</option>
                <option value="DnsTxt">Bản ghi DNS TXT</option>
              </select>
            </label>
            <button
              className="secondary"
              type="button"
              disabled={busy || pending}
              onClick={() => void act('challenge')}
            >
              {proof.value ? 'Tạo mã xác minh mới' : 'Tạo mã xác minh'}
            </button>
          </div>
          <p className="ownership-note">
            Mã có hạn 30 phút. Tạo mã mới sẽ tạm dừng kế hoạch đang hoạt động; kết quả xác minh
            thành công có hiệu lực 30 ngày.
          </p>
          {Boolean(proof.value) && status !== 'Expired' && (
            <div className="ownership-instructions">
              {proof.method === 'File' ? (
                <>
                  <p>
                    <strong>1.</strong> Tải file và đặt lên đúng đường dẫn trên website:
                  </p>
                  <code>{String(proof.fileUrl)}</code>
                  <a
                    className="secondary"
                    download={String(proof.fileName)}
                    href={`data:text/plain;charset=utf-8,${encodeURIComponent(String(proof.value) + '\n')}`}
                  >
                    Tải file xác minh
                  </a>
                  <p>
                    File phải truy cập được trực tiếp, không yêu cầu đăng nhập và không chuyển
                    hướng. Nội dung chỉ gồm:
                  </p>
                  <p className="ownership-note">
                    Với website Internet, file được kiểm tra qua HTTP cổng 80 hoặc HTTPS cổng 443.
                    Website nội bộ cần được quản trị viên máy quét cho phép.
                  </p>
                </>
              ) : (
                <>
                  <p>
                    <strong>1.</strong> Trong dịch vụ DNS của tên miền, thêm bản ghi loại{' '}
                    <strong>TXT</strong> với tên:
                  </p>
                  <code>{String(proof.dnsName)}</code>
                  <p>
                    Đặt giá trị bản ghi chính xác như dưới đây. Chờ DNS cập nhật trước khi kiểm tra.
                  </p>
                </>
              )}
              <code>{String(proof.value)}</code>
              {status !== 'Verified' && (
                <>
                  <p>
                    <strong>2.</strong> Sau khi đặt mã, yêu cầu máy quét kiểm tra:
                  </p>
                  <button
                    className="primary"
                    type="button"
                    disabled={busy || pending}
                    onClick={() => void act('check')}
                  >
                    {pending ? 'Đang chờ kiểm tra…' : 'Kiểm tra xác minh'}
                  </button>
                  <p className="ownership-note">
                    Worker phải đang hoạt động. Chỉ kết quả do máy quét kiểm tra thành công mới cho
                    phép quét website.
                  </p>
                </>
              )}
            </div>
          )}
        </>
      ) : (
        proof && (
          <p className="ownership-note">
            Chủ tài sản thực hiện đặt mã và yêu cầu xác minh. Nhân sự phụ trách không thể phê duyệt
            thay bước này.
          </p>
        )
      )}
    </section>
  );
}
