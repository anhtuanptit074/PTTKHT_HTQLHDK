import type { Context, Row } from './api';
import { number, text } from './api';
import type { Field } from './components';
import { labels } from './components';
import type { ScheduleConfig } from './SchedulePreview';
import { assetLabel } from './resourceContext';

export type FormSpec = {
  title: string;
  path: string;
  fields: Field[];
  method?: string;
  version?: number;
  schedule?: ScheduleConfig;
  defaults?: Row;
  contextRow?: Row;
  contextTab?: string;
};
export type Inputs = {
  context: Context;
  users: Row[];
  profiles: Row[];
  scopes: Row[];
  assets: Row[];
};
export const reason: Field = { name: 'reason', label: 'Lý do / căn cứ', type: 'textarea' };
export const choices = (values: string[]) =>
  values.map((value) => ({ value, label: labels[value] || value }));
export const pick = (
  name: string,
  label: string,
  rows: Row[],
  value?: number,
  display = 'displayName',
): Field => ({
  name,
  label,
  type: 'select',
  value,
  options: rows.map((r) => ({
    value: number(r, 'id'),
    label:
      name === 'zapProfileId'
        ? `${text(r, 'code')} · ${text(r, 'name')} · Cấu hình v${number(r, 'versionNo')}`
        : text(r, display) || text(r, 'code'),
  })),
});
function scopeChoice(scope: Row, inputs: Inputs): string {
  const asset = inputs.context.assets.items.find((item) => item.id === scope.assetId) || {};
  return `${assetLabel({ assetCode: asset.code, assetName: asset.name }) || `Tài sản #${scope.assetId}`} · Phạm vi v${scope.versionNo} (#${scope.id})`;
}
const when = (name: string, label: string, value?: string): Field => ({
  name,
  label,
  type: 'datetime-local',
  value: value || new Date().toISOString(),
});
const memo = (name: string, label: string, value?: string): Field => ({
  name,
  label,
  type: 'textarea',
  value,
});
const select = (name: string, label: string, values: string[], value?: string): Field => ({
  name,
  label,
  type: 'select',
  options: choices(values),
  value,
});

export const workflowLabels: Record<string, string> = {
  summary: 'Tóm tắt kết quả',
  coverage: 'Phạm vi đã kiểm tra và phần còn thiếu',
  technicalAnalysis: 'Phân tích kỹ thuật và bằng chứng',
  severityProposal: 'Đề xuất mức độ ưu tiên',
  recommendations: 'Khuyến nghị kỹ thuật ban đầu',
  rootCause: 'Nguyên nhân',
  proposedAction: 'Phương án khắc phục',
  implementationSteps: 'Các bước và thời gian dự kiến',
  verificationSteps: 'Cách kiểm tra sau sửa',
  remediationAction: 'Biện pháp đã thực hiện',
  evidenceSummary: 'Bằng chứng và thay đổi trước/sau',
  selfTestResults: 'Kết quả tự kiểm tra',
  remainingIssues: 'Vấn đề còn tồn tại (ghi Không nếu không có)',
};
export function workflowFields(kind: string, content: Row = {}): Field[] {
  const keys =
    kind === 'Analysis'
      ? ['summary', 'coverage', 'technicalAnalysis', 'severityProposal', 'recommendations']
      : kind === 'RemediationPlan'
        ? ['rootCause', 'proposedAction', 'implementationSteps', 'verificationSteps']
        : ['remediationAction', 'evidenceSummary', 'selfTestResults', 'remainingIssues'];
  return keys.map((key) => memo(key, workflowLabels[key], text(content, key)));
}

export function creation(tab: string, inputs: Inputs, row: Row = {}): FormSpec | null {
  const humans = inputs.users.filter((u) => text(u, 'accountKind') === 'Human');
  const field = (name: string, label: string, value?: string | number): Field => ({
    name,
    label,
    value: value ?? text(row, name),
  });
  if (tab === 'assets')
    return {
      title: 'Khai báo tài sản',
      path: 'assets',
      fields: [
        field('code', 'Mã tài sản'),
        field('name', 'Tên website'),
        field('baseUrl', 'URL gốc'),
        select(
          'environment',
          'Môi trường',
          ['Test', 'Staging', 'Production'],
          text(row, 'environment') || 'Test',
        ),
        pick(
          'ownerId',
          'Chủ tài sản',
          inputs.context.grants.some((g) => g.role === 'SECURITY')
            ? humans
            : humans.filter((u) => u.id === inputs.context.userId),
          number(row, 'ownerId') || inputs.context.userId,
        ),
        select(
          'criticality',
          'Mức quan trọng nghiệp vụ',
          ['Low', 'Medium', 'High', 'Critical'],
          text(row, 'criticality') || 'Medium',
        ),
        field(
          'dataClassification',
          'Phân loại dữ liệu',
          text(row, 'dataClassification') || 'Internal',
        ),
        {
          name: 'internetExposed',
          label: 'Công khai trên Internet',
          type: 'checkbox',
          value: Boolean(row.internetExposed),
        },
      ],
    };
  if (tab === 'plans')
    return {
      title: 'Tạo kế hoạch quét',
      path: 'plans',
      schedule: { kind: 'plan' },
      fields: [
        field('code', 'Mã kế hoạch'),
        field('name', 'Tên kế hoạch'),
        pick(
          'scopeId',
          'Phạm vi đã duyệt',
          inputs.scopes
            .filter((s) => s.status === 'Approved')
            .map((s) => ({
              ...s,
              displayName: scopeChoice(s, inputs),
            })),
          number(row, 'scopeId'),
        ),
        pick(
          'zapProfileId',
          'Cấu hình quét đã duyệt',
          inputs.profiles.filter((p) => p.status === 'Active'),
          number(row, 'zapProfileId'),
          'name',
        ),
        pick(
          'operatorId',
          'Người vận hành',
          humans.filter((u) => u.id === inputs.context.userId),
          number(row, 'operatorId') || inputs.context.userId,
        ),
        {
          ...field('recurrenceRule', 'Chu kỳ quét', text(row, 'recurrenceRule') || 'FREQ=DAILY'),
          type: 'recurrence',
          hint: 'Giờ quét lấy từ thời điểm bắt đầu hiệu lực; ngày không tồn tại trong tháng được bỏ qua.',
        },
        field('timezone', 'Múi giờ', text(row, 'timezone') || 'Asia/Bangkok'),
        when(
          'effectiveFrom',
          'Bắt đầu hiệu lực',
          text(row, 'effectiveFrom') || new Date(Date.now() + 15 * 60000).toISOString(),
        ),
        {
          ...when('effectiveUntil', 'Kết thúc (tùy chọn)', text(row, 'effectiveUntil')),
          required: false,
          value: text(row, 'effectiveUntil'),
        },
      ],
    };
  if (tab === 'profiles')
    return {
      title: 'Tạo phiên bản cấu hình quét',
      path: 'profiles',
      schedule: { kind: 'profile' },
      fields: [
        {
          ...pick(
            'previewScopeId',
            'Phạm vi để kiểm tra thời lượng (tùy chọn)',
            inputs.scopes
              .filter((scope) => scope.status === 'Approved')
              .map((scope) => ({
                ...scope,
                displayName: scopeChoice(scope, inputs),
              })),
          ),
          required: false,
          hint: 'Chỉ dùng để đề xuất thời lượng, không gắn cấu hình quét vào tài sản.',
        },
        field('code', 'Mã cấu hình quét'),
        field('name', 'Tên cấu hình quét'),
        select(
          'spiderKind',
          'Spider',
          ['Traditional', 'Client'],
          text(row, 'spiderKind') || 'Traditional',
        ),
        {
          ...field(
            'maxDurationMinutes',
            'Thời gian tối đa (phút)',
            number(row, 'maxDurationMinutes') || 30,
          ),
          type: 'number',
        },
        {
          ...field(
            'requestDelayMs',
            'Khoảng nghỉ request (ms)',
            number(row, 'requestDelayMs') || 250,
          ),
          type: 'number',
        },
        {
          ...field('threadPerHost', 'Luồng trên host', number(row, 'threadPerHost') || 2),
          type: 'number',
        },
        select(
          'reportFormat',
          'Định dạng báo cáo',
          ['JSON', 'XML'],
          text(row, 'reportFormat') || 'JSON',
        ),
        pick(
          'serviceUserId',
          'Tài khoản dịch vụ',
          inputs.users.filter((u) => u.accountKind === 'Service'),
          number(row, 'serviceUserId'),
        ),
        select('authKind', 'Xác thực', ['None', 'Header'], text(row, 'authKind') || 'None'),
        { ...field('authHeaderName', 'Tên header'), required: false },
        {
          ...field('authSecretRef', 'Tham chiếu bí mật'),
          required: false,
          hint: 'env:HTQLHDK_ZAP_…; không nhập token thật.',
        },
        {
          name: 'activeScanEnabled',
          label: 'Đề nghị bật active scan',
          type: 'checkbox',
          value: Boolean(row.activeScanEnabled),
        },
      ],
    };
  if (tab === 'users')
    return {
      title: 'Tạo tài khoản',
      path: 'users',
      fields: [
        field('username', 'Tên đăng nhập'),
        field('displayName', 'Họ tên'),
        select('accountKind', 'Loại', ['Human', 'Service'], 'Human'),
        {
          name: 'password',
          label: 'Mật khẩu (người dùng)',
          type: 'password',
          required: false,
          hint: 'Tối thiểu 12 ký tự. Tài khoản dịch vụ không có mật khẩu.',
        },
      ],
    };
  if (tab === 'access-grants')
    return {
      title: 'Cấp quyền theo tài sản',
      path: 'access-grants',
      fields: [
        {
          ...pick('userId', 'Người dùng', humans, number(row, 'userId') || undefined),
          options: humans.map((user) => ({
            value: number(user, 'id'),
            label: text(user, 'username')
              ? `${text(user, 'displayName')} (${text(user, 'username')})`
              : text(user, 'displayName'),
          })),
        },
        select(
          'roleCode',
          'Vai trò',
          ['ADMIN', 'SECURITY', 'SCAN_OPERATOR', 'REMEDIATOR', 'AUDITOR'],
          text(row, 'roleCode') || undefined,
        ),
        {
          ...pick('assetId', 'Tài sản', inputs.assets, number(row, 'assetId') || undefined, 'name'),
          required: false,
          hint: 'ADMIN để trống. Vai trò không gắn tài sản không cấp quyền trên mọi tài sản.',
        },
      ],
    };
  return null;
}
export function actions(
  tab: string,
  row: Row,
  inputs: Inputs,
): { label: string; spec: FormSpec }[] {
  const { context } = inputs;
  const has = (role: string, asset?: number) =>
    context.grants.some((g) => g.role === role && (asset === undefined || g.assetId === asset));
  const humans = inputs.users.filter((u) => u.accountKind === 'Human');
  const id = number(row, 'id');
  const asset =
    number(row, 'assetId') ||
    (tab === 'assets' ? id : number((row.finding as Row) || {}, 'assetId'));
  const security =
    has('SECURITY', asset) &&
    number(
      context.assets.items.find((item) => number(item, 'id') === asset) || {},
      'securityOfficerId',
    ) === context.userId;
  const result: { label: string; spec: FormSpec }[] = [];
  const add = (label: string, path: string, fields: Field[], method = 'POST') =>
    result.push({
      label,
      spec: {
        title: label,
        path,
        fields,
        method,
        version: number(row, 'version') || undefined,
        schedule:
          path === `plans/${id}/runs`
            ? { kind: 'run', planId: id }
            : path === `plans/${id}/transitions` && ['Draft', 'Paused'].includes(status)
              ? { kind: 'run', planId: id, activating: true, readOnly: true }
              : path === `tickets/${id}/verification-plans`
                ? { kind: 'verification', ticketId: id }
                : method === 'PUT' && tab === 'plans'
                  ? { kind: 'plan' }
                  : method === 'PUT' && tab === 'profiles'
                    ? { kind: 'profile' }
                    : undefined,
      },
    });
  const status = text(row, 'status');
  if (
    tab === 'assets' &&
    status === 'Draft' &&
    (number(row, 'ownerId') === context.userId || security)
  )
    add('Sửa thông tin tài sản', `assets/${id}`, creation('assets', inputs, row)!.fields, 'PATCH');
  if (tab === 'assets' && security && ['Active', 'Suspended'].includes(status))
    add('Chuyển trạng thái tài sản', `assets/${id}/transitions`, [
      select('toStatus', 'Trạng thái', [status === 'Active' ? 'Suspended' : 'Active', 'Retired']),
      reason,
    ]);
  if (tab === 'assignments' && context.isAdmin && status !== 'Retired') {
    const eligibleFor = (role: string) =>
      humans.filter(
        (user) => user.isActive !== false && Array.isArray(user.roles) && user.roles.includes(role),
      );
    add('Phân công nhân sự phụ trách', `assets/${id}/assignment`, [
      pick(
        'securityOfficerId',
        'Security phụ trách',
        eligibleFor('SECURITY'),
        number(row, 'securityOfficerId'),
      ),
      pick(
        'operatorId',
        'Operator phụ trách',
        eligibleFor('SCAN_OPERATOR'),
        number(row, 'operatorId'),
      ),
      pick(
        'remediatorId',
        'Remediator phụ trách',
        eligibleFor('REMEDIATOR'),
        number(row, 'remediatorId'),
      ),
      reason,
    ]);
  }
  if (tab === 'tickets' && security && row.hasEvidence)
    add('Tải bằng chứng gốc', `tickets/${id}/evidence`, [reason], 'GET');
  if (tab === 'profiles') {
    if (status === 'Draft' && number(row, 'createdBy') === context.userId && has('SCAN_OPERATOR')) {
      add(
        'Sửa cấu hình quét nháp',
        `profiles/${id}`,
        creation('profiles', inputs, row)!.fields,
        'PUT',
      );
      add('Gửi cấu hình quét để duyệt', `profiles/${id}/submit`, [reason]);
    }
    if (status === 'Pending Approval' && has('SECURITY'))
      add('Phê duyệt cấu hình quét', `profiles/${id}/decision`, [
        select('decision', 'Quyết định', ['Approved', 'Rejected']),
        {
          name: 'activeScanApproved',
          label: 'Cho phép active scan theo cấu hình quét',
          type: 'checkbox',
        },
        reason,
      ]);
    if (status === 'Active' && has('SECURITY'))
      add('Ngừng sử dụng cấu hình quét', `profiles/${id}/retire`, [reason]);
  }
  if (tab === 'plans') {
    const planOperator =
      number(row, 'operatorId') === context.userId && has('SCAN_OPERATOR', asset);
    if (
      planOperator &&
      number(row, 'createdBy') === context.userId &&
      ['Draft', 'Changes Requested', 'Paused'].includes(status) &&
      row.planKind === 'Periodic'
    ) {
      add(
        'Sửa kế hoạch trước khi chạy',
        `plans/${id}`,
        creation('plans', inputs, row)!.fields,
        'PUT',
      );
    }
    if (
      planOperator &&
      number(row, 'createdBy') === context.userId &&
      ['Draft', 'Changes Requested'].includes(status)
    )
      add('Gửi kế hoạch để duyệt', `plans/${id}/submit`, [reason]);
    if (security && status === 'Pending Approval')
      add('Xét duyệt kế hoạch', `plans/${id}/decision`, [
        select('decision', 'Quyết định', ['Approved', 'Changes Requested']),
        reason,
      ]);
    if (security && ['Active', 'Paused'].includes(status))
      add('Tạm dừng / tiếp tục kế hoạch', `plans/${id}/transitions`, [
        select(
          'toStatus',
          'Trạng thái',
          status === 'Active' ? ['Paused', 'Cancelled'] : ['Active', 'Cancelled'],
        ),
        reason,
      ]);
    if (status === 'Active' && (security || planOperator))
      add('Tạo lần quét đúng lịch', `plans/${id}/runs`, [
        when('scheduledFor', 'Thời điểm quét', text(row, 'nextDueAt')),
      ]);
  }
  if (tab === 'findings' && security) {
    if (['New', 'Triaged', 'Assigned', 'In Progress', 'Reopened'].includes(status))
      add('Xác nhận Final Severity', `findings/${id}/assess`, [
        select(
          'finalSeverity',
          'Mức độ cuối cùng',
          ['Informational', 'Low', 'Medium', 'High', 'Critical'],
          text(row, 'finalSeverity'),
        ),
        reason,
      ]);
    if (['New', 'Triaged'].includes(status))
      add('Kết quả sai / ngoài phạm vi', `findings/${id}/disposition`, [
        select('toStatus', 'Kết luận', ['False Positive', 'Cancelled']),
        reason,
      ]);
    if (['Triaged', 'Reopened'].includes(status))
      add('Phân công khắc phục', `findings/${id}/tickets`, [
        pick(
          'assigneeId',
          'Remediator phụ trách tài sản',
          humans.filter(
            (user) =>
              user.id ===
              number(
                context.assets.items.find((item) => number(item, 'id') === asset) || {},
                'remediatorId',
              ),
          ),
        ),
        when('dueAt', 'Hạn xử lý', new Date(Date.now() + 7 * 86400000).toISOString()),
        reason,
      ]);
  }
  if (tab === 'tickets') {
    const findingStatus = text((row.finding as Row) || row, 'status');
    const progress = [
      memo('rootCauseMasked', 'Nguyên nhân', text(row, 'rootCauseMasked')),
      memo('remediationActionMasked', 'Biện pháp khắc phục', text(row, 'remediationActionMasked')),
      memo(
        'evidenceSummaryMasked',
        'Bằng chứng / kết quả kiểm tra',
        text(row, 'evidenceSummaryMasked'),
      ),
    ];
    if (
      number(row, 'assigneeId') === context.userId &&
      has('REMEDIATOR', asset) &&
      ['Assigned', 'In Progress'].includes(findingStatus)
    ) {
      add('Cập nhật tiến độ', `tickets/${id}/progress`, [
        {
          name: 'progressPercent',
          label: 'Tiến độ (%)',
          type: 'number',
          value: number(row, 'progressPercent'),
        },
        ...progress,
      ]);
      if (!row.workflowRequired)
        add('Gửi xác minh', `tickets/${id}/submit-verification`, progress.slice(1));
    }
    if (security && ['Assigned', 'In Progress', 'Reopened'].includes(findingStatus))
      add('Đổi phân công / hạn xử lý', `tickets/${id}/assignment`, [
        pick(
          'assigneeId',
          'Remediator phụ trách tài sản',
          humans.filter(
            (user) =>
              user.id ===
              number(
                context.assets.items.find((item) => number(item, 'id') === asset) || {},
                'remediatorId',
              ),
          ),
          number(row, 'assigneeId'),
        ),
        when('dueAt', 'Hạn xử lý', text(row, 'dueAt')),
        reason,
      ]);
    if (security && findingStatus === 'Pending Verification')
      add('Lập kế hoạch xác minh', `tickets/${id}/verification-plans`, [
        pick(
          'scopeId',
          'Phạm vi đã duyệt',
          inputs.scopes
            .filter((s) => number(s, 'assetId') === asset && s.status === 'Approved')
            .map((s) => ({ ...s, displayName: scopeChoice(s, inputs) })),
        ),
        pick(
          'zapProfileId',
          'Cấu hình quét',
          inputs.profiles.filter((p) => p.status === 'Active'),
          undefined,
          'name',
        ),
        pick(
          'operatorId',
          'Operator phụ trách tài sản',
          humans.filter(
            (user) =>
              user.id ===
              number(
                context.assets.items.find((item) => number(item, 'id') === asset) || {},
                'operatorId',
              ),
          ),
        ),
        when('requestedFor', 'Thời điểm xác minh', new Date(Date.now() + 15 * 60000).toISOString()),
      ]);
  }
  if (tab === 'runs') {
    const operator = number(row, 'operatorId') === context.userId && has('SCAN_OPERATOR', asset);
    const assignedOperator =
      operator &&
      number(
        context.assets.items.find((item) => number(item, 'id') === asset) || {},
        'operatorId',
      ) === context.userId;
    if (
      ['Planned', 'Queued', 'Running'].includes(text(row, 'scanStatus')) &&
      (security || operator)
    )
      add('Dừng / hủy lần quét', `runs/${id}/cancel`, [reason]);
    if (['Planned', 'Queued'].includes(text(row, 'scanStatus')) && operator)
      add('Ghi nhận quét ngoài hệ thống', `runs/${id}/record-result`, [
        select('scanStatus', 'Kết quả', ['Completed', 'Failed']),
        when('startedAt', 'Bắt đầu'),
        when('finishedAt', 'Kết thúc'),
        reason,
      ]);
    if (row.reportStatus === 'Processed' && (security || assignedOperator))
      add('Tải báo cáo gốc', `runs/${id}/raw-report`, [reason], 'GET');
    if (
      row.planKind === 'Verification' &&
      row.reportStatus === 'Processed' &&
      !row.verificationOutcome &&
      security
    )
      add('Kết luận xác minh', `runs/${id}/verification-decision`, [
        {
          name: 'coverageConfirmed',
          label: 'Tôi xác nhận coverage đầy đủ cho phạm vi cần xác minh',
          type: 'checkbox',
        },
        reason,
      ]);
  }
  const report = (label: string, kind: string, defaults: Row, content: Row = {}) =>
    result.push({
      label,
      spec: {
        title: label,
        path: 'workflow-reports',
        defaults: { reportKind: kind, ...defaults },
        fields: workflowFields(kind, content),
      },
    });
  if (
    tab === 'runs' &&
    number(row, 'operatorId') === context.userId &&
    row.scanStatus === 'Completed' &&
    row.reportStatus === 'Processed'
  )
    report('Lập báo cáo phân tích', 'Analysis', { runId: id });
  if (
    tab === 'tickets' &&
    number(row, 'assigneeId') === context.userId &&
    has('REMEDIATOR', asset) &&
    ['Assigned', 'In Progress'].includes(text((row.finding as Row) || {}, 'status'))
  ) {
    report('Lập phương án khắc phục', 'RemediationPlan', { ticketId: id });
    report('Lập báo cáo kết quả khắc phục', 'RemediationResult', { ticketId: id });
  }
  if (tab === 'workflow-reports') {
    const content = (row.content as Row) || {};
    if (number(row, 'authorId') === context.userId && status === 'Draft') {
      add(
        'Sửa hồ sơ nháp',
        `workflow-reports/${id}`,
        workflowFields(text(row, 'reportKind'), content),
        'PUT',
      );
      add('Gửi hồ sơ để duyệt', `workflow-reports/${id}/submit`, [reason]);
    }
    if (
      number(row, 'authorId') === context.userId &&
      ['Approved', 'Changes Requested'].includes(status)
    )
      report(
        'Tạo phiên bản hồ sơ mới',
        text(row, 'reportKind'),
        { runId: row.runId, ticketId: row.ticketId },
        content,
      );
    if (security && status === 'Pending Approval')
      add('Xét duyệt hồ sơ', `workflow-reports/${id}/decision`, [
        select('decision', 'Quyết định', ['Approved', 'Changes Requested']),
        reason,
      ]);
  }
  if (tab === 'users' && context.isAdmin)
    add(
      'Sửa / khóa tài khoản',
      `users/${id}`,
      [
        { name: 'displayName', label: 'Tên hiển thị', value: text(row, 'displayName') },
        {
          name: 'isActive',
          label: 'Cho phép hoạt động',
          type: 'checkbox',
          value: Boolean(row.isActive),
        },
        {
          name: 'password',
          label: 'Mật khẩu mới (để trống giữ nguyên)',
          type: 'password',
          required: false,
        },
      ],
      'PATCH',
    );
  if (tab === 'access-grants' && context.isAdmin) {
    const fields = creation('access-grants', inputs, row)!.fields.filter(
      (field) => field.name !== 'userId',
    );
    if (row.revokedAt) {
      add('Cấp lại quyền', 'access-grants', [...fields, reason]);
      result.at(-1)!.spec.defaults = { userId: number(row, 'userId') };
    } else if (!(number(row, 'userId') === context.userId && row.roleCode === 'ADMIN')) {
      add('Thay đổi quyền', `access-grants/${id}`, [...fields, reason], 'PUT');
      add('Thu hồi quyền', `access-grants/${id}/revoke`, [reason]);
    }
  }
  return result;
}
