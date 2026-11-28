import { useEffect, useRef, useState } from 'react';
import { request } from './api';
import type { Row } from './api';

export type ScheduleConfig = {
  kind: 'plan' | 'verification' | 'run' | 'scope' | 'profile';
  assetId?: number;
  scopeId?: number;
  ticketId?: number;
  planId?: number;
  windows?: Row[];
  activating?: boolean;
  readOnly?: boolean;
};
type Slot = { startsAt: string; endsAt: string };
type Preview = {
  timezone: string;
  durationMinutes: number;
  effectiveFrom: string;
  effectiveUntil: string | null;
  maxAvailableMinutes: number;
  warnings: string[];
  current: (Slot & { valid: boolean; reason: string | null }) | null;
  slots: Slot[];
};
export function schedulePayload(values: Row, config: ScheduleConfig): Row {
  const body: Row = { ...config };
  for (const key of [
    'scopeId',
    'zapProfileId',
    'operatorId',
    'recurrenceRule',
    'timezone',
    'effectiveFrom',
    'effectiveUntil',
    'requestedFor',
    'maxDurationMinutes',
  ]) {
    if (values[key] !== undefined) body[key] = values[key];
  }
  if (config.kind === 'profile') body.scopeId = values.previewScopeId;
  return body;
}
export function suggestedScopeWindow(now = new Date()): Row {
  const parts = (date: Date) =>
    Object.fromEntries(
      new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Bangkok',
        weekday: 'short',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
      })
        .formatToParts(date)
        .map((part) => [part.type, part.value]),
    );
  const start = parts(new Date(now.getTime() + 15 * 60000));
  const end = parts(new Date(now.getTime() + 75 * 60000));
  const startTime = `${start.hour}:${start.minute}`;
  const endTime = `${end.hour}:${end.minute}`;
  return {
    weekdayIso: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(start.weekday) + 1,
    startTime,
    endTime,
    endsNextDay: endTime <= startTime,
    timezone: 'Asia/Bangkok',
  };
}
export function SchedulePreview({
  config,
  revision,
  read,
  apply,
}: {
  config: ScheduleConfig;
  revision: number;
  read: () => Row;
  apply: (field: string, iso: string) => void;
}) {
  const [data, setData] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState('');
  const epoch = useRef(0);
  const configKey = JSON.stringify(config);
  useEffect(() => {
    epoch.current++;
    setData(null);
    setError('');
    setBusy(false);
    return () => {
      epoch.current++;
    };
  }, [revision, configKey]);
  const format = (iso: string) =>
    new Intl.DateTimeFormat('vi-VN', {
      timeZone: data?.timezone || 'Asia/Bangkok',
      weekday: 'short',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).format(new Date(iso));
  async function preview() {
    const body = schedulePayload(read(), config);
    if (
      ['plan', 'verification'].includes(config.kind) &&
      (!body.scopeId || !body.zapProfileId || !body.operatorId)
    ) {
      setError('Chọn phạm vi, cấu hình quét và người vận hành trước khi tìm lịch.');
      return;
    }
    if (config.kind === 'profile' && !body.scopeId) {
      setError('Chọn phạm vi để kiểm tra thời lượng cấu hình quét.');
      return;
    }
    const currentEpoch = ++epoch.current;
    setBusy(true);
    setError('');
    setSelected('');
    try {
      const result = await request<Preview>('schedule/preview', 'POST', body);
      if (epoch.current === currentEpoch) setData(result);
    } catch (caught) {
      if (epoch.current === currentEpoch)
        setError(caught instanceof Error ? caught.message : 'Không tìm được lịch.');
    } finally {
      if (epoch.current === currentEpoch) setBusy(false);
    }
  }
  const field = config.readOnly
    ? ''
    : config.kind === 'plan'
      ? 'effectiveFrom'
      : config.kind === 'verification'
        ? 'requestedFor'
        : config.kind === 'run'
          ? 'scheduledFor'
          : '';
  return (
    <section className="schedule-preview full" aria-label="Hỗ trợ chọn thời gian">
      <div className="panel-heading">
        <div>
          <h3>Hỗ trợ chọn thời gian</h3>
          <p className="muted">
            Đối chiếu phạm vi, khung giờ và thời lượng. Dành 10 phút chuẩn bị cho kế hoạch mới.
          </p>
        </div>
        <button type="button" className="secondary" onClick={() => void preview()} disabled={busy}>
          {busy
            ? 'Đang tìm lịch…'
            : config.kind === 'profile'
              ? 'Kiểm tra thời lượng phù hợp'
              : config.kind === 'scope'
                ? 'Kiểm tra khung giờ'
                : 'Đề xuất lịch phù hợp'}
        </button>
      </div>
      {error && (
        <p className="error-banner" role="alert">
          {error}
        </p>
      )}
      {selected && (
        <p className="schedule-success" role="status">
          {selected}
        </p>
      )}
      {data && (
        <div aria-live="polite">
          <p className="muted">
            Múi giờ: {data.timezone} · Thời lượng tối đa: {data.durationMinutes} phút.
            <br />
            Phạm vi: {format(data.effectiveFrom)} →{' '}
            {data.effectiveUntil ? format(data.effectiveUntil) : 'Chưa đặt ngày kết thúc'}.
          </p>
          {data.current && (
            <p className={data.current.valid ? 'schedule-success' : 'schedule-warning'}>
              Kỳ theo cấu hình hiện tại: {format(data.current.startsAt)}.{' '}
              {data.current.valid
                ? 'Nằm trong thời gian được phép.'
                : data.current.reason || 'Cấu hình hiện tại chưa đủ điều kiện.'}
            </p>
          )}
          {data.warnings.map((warning) => (
            <p className="schedule-warning" key={warning}>
              {warning}
            </p>
          ))}
          {config.kind === 'profile' && data.maxAvailableMinutes > 0 && (
            <p>
              Khung giờ phù hợp dài tối đa {data.maxAvailableMinutes} phút trong khoảng hiệu lực.
            </p>
          )}
          {data.slots.length > 0 && (
            <>
              <p>
                {field
                  ? 'Chọn một thời điểm để điền vào biểu mẫu:'
                  : 'Các khoảng có thể bố trí một lần quét:'}
              </p>
              <div className="schedule-slots">
                {data.slots.map((slot) =>
                  field ? (
                    <button
                      type="button"
                      className="secondary"
                      key={slot.startsAt}
                      onClick={() => {
                        const message = `Đã điền thời điểm ${format(slot.startsAt)}. Kiểm tra biểu mẫu rồi lưu.`;
                        apply(field, slot.startsAt);
                        setSelected(message);
                      }}
                    >
                      {format(slot.startsAt)}
                      <small>Kết thúc tối đa: {format(slot.endsAt)}</small>
                    </button>
                  ) : (
                    <div className="schedule-slot" key={slot.startsAt}>
                      {format(slot.startsAt)}
                      <small>Đến {format(slot.endsAt)}</small>
                    </div>
                  ),
                )}
              </div>
            </>
          )}
          {data.slots.length === 0 && (
            <p className="muted">
              Cần điều chỉnh cấu hình hoặc chọn phạm vi khác trước khi lập lịch.
            </p>
          )}
        </div>
      )}
      <small className="muted">
        Gợi ý được tính tại thời điểm yêu cầu, tìm trong tối đa 90 ngày. Hệ thống kiểm tra lại khi
        lưu và chạy.
      </small>
    </section>
  );
}
