import { describe, expect, it } from 'vitest';
import { actions, creation } from './forms';
import type { Inputs } from './forms';

function inputs(grants: Inputs['context']['grants'], officer = 7): Inputs {
  return {
    context: {
      userId: 7,
      displayName: 'Test',
      grants,
      isAdmin: grants.some((g) => g.role === 'ADMIN'),
      assets: { items: [{ id: 11, securityOfficerId: officer }] },
    },
    users: [],
    profiles: [],
    scopes: [],
    assets: [],
  };
}
describe('business action visibility', () => {
  it('allows raw-report download only for the assigned current Operator after processing', () => {
    const row = {
      id: 96,
      assetId: 11,
      operatorId: 7,
      scanStatus: 'Completed',
      reportStatus: 'Processed',
    };
    const operator = inputs([{ id: 1, role: 'SCAN_OPERATOR', assetId: 11 }]);
    operator.context.assets.items[0].operatorId = 7;
    const download = (data: typeof row, actor: Inputs) =>
      actions('runs', data, actor).find((a) => a.spec.path.endsWith('/raw-report'));
    expect(download(row, operator)?.spec.method).toBe('GET');
    expect(download(row, operator)?.spec.fields).toEqual([
      { name: 'reason', label: 'Lý do / căn cứ', type: 'textarea' },
    ]);
    expect(download({ ...row, reportStatus: 'Not Received' }, operator)).toBeUndefined();
    expect(download({ ...row, reportStatus: 'Rejected' }, operator)).toBeUndefined();
    expect(download({ ...row, operatorId: 9 }, operator)).toBeUndefined();
    operator.context.assets.items[0].operatorId = 9;
    expect(download(row, operator)).toBeUndefined();
    operator.context.assets.items[0].operatorId = 7;
    operator.context.grants = [{ id: 2, role: 'SCAN_OPERATOR', assetId: null }];
    expect(download(row, operator)).toBeUndefined();
    operator.context.grants = [{ id: 3, role: 'SCAN_OPERATOR', assetId: 12 }];
    expect(download(row, operator)).toBeUndefined();
    operator.context.grants = [];
    expect(download(row, operator)).toBeUndefined();
  });
  it('preserves raw-report download for responsible Security without giving Operator review rights', () => {
    const row = {
      id: 96,
      assetId: 11,
      operatorId: 7,
      scanStatus: 'Completed',
      reportStatus: 'Processed',
      planKind: 'Verification',
    };
    const security = inputs([{ id: 1, role: 'SECURITY', assetId: 11 }]);
    expect(actions('runs', row, security).some((a) => a.spec.path.endsWith('/raw-report'))).toBe(
      true,
    );
    const operator = inputs([{ id: 2, role: 'SCAN_OPERATOR', assetId: 11 }]);
    operator.context.assets.items[0].operatorId = 7;
    expect(
      actions('runs', row, operator).some((a) => a.spec.path.endsWith('/verification-decision')),
    ).toBe(false);
    expect(
      actions('findings', { id: 1, assetId: 11, status: 'New' }, operator).some((a) =>
        a.spec.path.endsWith('/assess'),
      ),
    ).toBe(false);
  });
  it('only ADMIN can replace active grants and cannot replace its own ADMIN grant', () => {
    const admin = inputs([{ id: 1, role: 'ADMIN', assetId: null }]);
    const row = { id: 20, userId: 9, roleCode: 'AUDITOR', assetId: 11, version: 5 };
    const update = actions('access-grants', row, admin).find((a) => a.spec.method === 'PUT')!;
    expect(update.spec.path).toBe('access-grants/20');
    expect(update.spec.version).toBe(5);
    expect(update.spec.fields.find((f) => f.name === 'roleCode')?.value).toBe('AUDITOR');
    expect(update.spec.fields.find((f) => f.name === 'assetId')?.value).toBe(11);
    expect(update.spec.fields.some((f) => f.name === 'userId')).toBe(false);
    expect(actions('access-grants', row, inputs([]))).toEqual([]);
    expect(
      actions('access-grants', { ...row, userId: 7, roleCode: 'ADMIN', assetId: null }, admin),
    ).toEqual([]);
  });
  it('regranting preserves the user and creates a new grant instead of editing history', () => {
    const admin = inputs([{ id: 1, role: 'ADMIN', assetId: null }]);
    const row = {
      id: 20,
      userId: 9,
      roleCode: 'AUDITOR',
      assetId: 11,
      revokedAt: '2026-11-22T00:00:00Z',
    };
    const available = actions('access-grants', row, admin);
    expect(available).toHaveLength(1);
    expect(available[0].label).toBe('Cấp lại quyền');
    expect(available[0].spec.path).toBe('access-grants');
    expect(available[0].spec.method).toBe('POST');
    expect(available[0].spec.defaults).toEqual({ userId: 9 });
    expect(available[0].spec.fields.some((f) => f.name === 'reason' && f.required !== false)).toBe(
      true,
    );
  });
  it('owner declaration has no staff-selection fields', () => {
    const form = creation('assets', inputs([]))!;
    expect(form.fields.map((field) => field.name)).not.toContain('securityOfficerId');
    expect(form.fields.map((field) => field.name)).not.toContain('operatorId');
  });
  it('only ADMIN assigns staff and dropdowns contain eligible active roles', () => {
    const admin = inputs([{ id: 1, role: 'ADMIN', assetId: null }]);
    admin.users = [
      { id: 8, displayName: 'Security', accountKind: 'Human', isActive: true, roles: ['SECURITY'] },
      {
        id: 9,
        displayName: 'Operator',
        accountKind: 'Human',
        isActive: true,
        roles: ['SCAN_OPERATOR'],
      },
      {
        id: 10,
        displayName: 'Inactive',
        accountKind: 'Human',
        isActive: false,
        roles: ['SECURITY'],
      },
    ];
    const assign = actions('assignments', { id: 11, status: 'Draft' }, admin)[0].spec;
    expect(
      assign.fields
        .find((field) => field.name === 'securityOfficerId')
        ?.options?.map((option) => option.value),
    ).toEqual([8]);
    expect(
      assign.fields
        .find((field) => field.name === 'operatorId')
        ?.options?.map((option) => option.value),
    ).toEqual([9]);
    expect(
      actions(
        'assignments',
        { id: 11, status: 'Draft' },
        inputs([{ id: 2, role: 'SECURITY', assetId: 11 }]),
      ),
    ).toEqual([]);
  });
  it('operator submits a draft plan while security reviews submitted plans', () => {
    const row = {
      id: 2,
      assetId: 11,
      operatorId: 7,
      createdBy: 7,
      status: 'Draft',
      planKind: 'Periodic',
    };
    const operator = inputs([{ id: 1, role: 'SCAN_OPERATOR', assetId: 11 }]);
    expect(
      actions('plans', row, operator).some((action) => action.spec.path.endsWith('/submit')),
    ).toBe(true);
    expect(
      actions('plans', { ...row, status: 'Pending Approval' }, operator).some((action) =>
        action.spec.path.endsWith('/decision'),
      ),
    ).toBe(false);
    expect(
      actions(
        'plans',
        { ...row, status: 'Pending Approval' },
        inputs([{ id: 2, role: 'SECURITY', assetId: 11 }]),
      ).some((action) => action.spec.path.endsWith('/decision')),
    ).toBe(true);
  });
  it('does not give an administrator severity or raw-report actions', () => {
    const admin = inputs([{ id: 1, role: 'ADMIN', assetId: null }]);
    expect(actions('findings', { id: 1, assetId: 11, status: 'New' }, admin)).toEqual([]);
    expect(
      actions(
        'runs',
        { id: 1, assetId: 11, operatorId: 8, scanStatus: 'Completed', reportStatus: 'Processed' },
        admin,
      ),
    ).toEqual([]);
  });
  it('requires a scoped security grant and the responsible officer', () => {
    const row = { id: 1, assetId: 11, status: 'New' };
    expect(actions('findings', row, inputs([{ id: 1, role: 'SECURITY', assetId: null }]))).toEqual(
      [],
    );
    expect(actions('findings', row, inputs([{ id: 1, role: 'SECURITY', assetId: 11 }], 9))).toEqual(
      [],
    );
    expect(
      actions('findings', row, inputs([{ id: 1, role: 'SECURITY', assetId: 11 }])).some((a) =>
        a.spec.path.endsWith('/assess'),
      ),
    ).toBe(true);
  });
  it('requires actual ticket assignment for progress updates', () => {
    const context = inputs([{ id: 1, role: 'REMEDIATOR', assetId: 11 }]);
    const row = {
      id: 3,
      assetId: 11,
      assigneeId: 9,
      status: 'Assigned',
      finding: { assetId: 11, status: 'Assigned' },
    };
    expect(actions('tickets', row, context)).toEqual([]);
    expect(
      actions('tickets', { ...row, assigneeId: 7 }, context).some((a) =>
        a.spec.path.endsWith('/progress'),
      ),
    ).toBe(true);
  });
  it('shows verification decisions only for processed verification runs', () => {
    const context = inputs([{ id: 1, role: 'SECURITY', assetId: 11 }]);
    const row = {
      id: 1,
      assetId: 11,
      planKind: 'Verification',
      scanStatus: 'Completed',
      reportStatus: 'Rejected',
    };
    expect(
      actions('runs', row, context).some((a) => a.spec.path.endsWith('/verification-decision')),
    ).toBe(false);
    expect(
      actions('runs', { ...row, reportStatus: 'Processed' }, context).some((a) =>
        a.spec.path.endsWith('/verification-decision'),
      ),
    ).toBe(true);
  });
});
