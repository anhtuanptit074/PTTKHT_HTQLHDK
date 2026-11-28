import { afterEach, describe, expect, it, vi } from 'vitest';
import { arrangeRows, scopeOptions } from './resourceContext';
import { requestList } from './api';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
import { ResourceContext } from './ResourceIdentity';

const filters = { search: '', assetId: '', scopeId: '', status: '', order: 'newest' as const };
const sources = [
  {
    assetId: 1,
    assetCode: 'MOC-1',
    assetName: 'Mộc Studio',
    scopeId: 11,
    scopeVersionNo: 1,
    planId: 21,
    planCode: 'PLAN-1',
    planVersionNo: 1,
    runId: 31,
    runCode: 'RUN-1',
    profileCode: 'PASSIVE',
    profileVersionNo: 2,
  },
  {
    assetId: 2,
    assetCode: 'MOC-2',
    assetName: 'Mộc Studio',
    scopeId: 12,
    scopeVersionNo: 2,
    planId: 22,
    planCode: 'PLAN-2',
    planVersionNo: 1,
    runId: 32,
    runCode: 'RUN-2',
    profileCode: 'PASSIVE',
    profileVersionNo: 2,
  },
];
afterEach(() => vi.unstubAllGlobals());
describe('resource context and list navigation', () => {
  it('orders all records before pagination, with deterministic asset ordering for equal names', () => {
    const rows = [
      { id: 1, assetCode: 'MOC-2' },
      { id: 9, assetCode: 'MOC-1' },
      { id: 8, assetCode: 'MOC-1' },
    ];
    expect(arrangeRows(rows, filters).map((row) => row.id)).toEqual([9, 8, 1]);
    expect(arrangeRows(rows, { ...filters, order: 'asset' }).map((row) => row.id)).toEqual([
      9, 8, 1,
    ]);
    expect(arrangeRows(rows, { ...filters, order: 'oldest' }).map((row) => row.id)).toEqual([
      1, 8, 9,
    ]);
    expect(rows.map((row) => row.id)).toEqual([1, 9, 8]);
  });
  it('requires the asset and scope to match the same actual source for shared configurations', () => {
    const rows = [{ id: 4, scanSources: sources }];
    expect(arrangeRows(rows, { ...filters, assetId: '1', scopeId: '12' })).toEqual([]);
    expect(arrangeRows(rows, { ...filters, assetId: '2', scopeId: '12' })).toHaveLength(1);
    expect(scopeOptions(rows, '1')).toEqual([{ value: '11', label: 'Phạm vi v1 (#11)' }]);
  });
  it('finds linked run codes and filters either execution or report status', () => {
    const rows = [
      { id: 4, scanStatus: 'Completed', reportStatus: 'Processed', scanSources: sources },
    ];
    expect(arrangeRows(rows, { ...filters, search: ' run-2 ', status: 'Processed' })).toHaveLength(
      1,
    );
    expect(
      arrangeRows(rows, { ...filters, search: 'Phạm vi v2', status: 'Completed' }),
    ).toHaveLength(1);
    expect(arrangeRows(rows, { ...filters, status: 'Rejected' })).toHaveLength(0);
  });
  it('shows every historical scope without inventing a single asset revision or profile owner', () => {
    const markup = renderToStaticMarkup(
      createElement(ResourceContext, {
        tab: 'findings',
        row: { id: 4, assetCode: 'MOC-1', assetName: 'Mộc Studio', scanSources: sources },
      }),
    );
    expect(markup).toContain('Phạm vi v1');
    expect(markup).toContain('Phạm vi v2');
    expect(markup).toContain('RUN-1');
    expect(markup).toContain('cấu hình v2');
    const shared = renderToStaticMarkup(
      createElement(ResourceContext, { tab: 'profiles', row: { id: 6, scanSources: [] } }),
    );
    expect(shared).toContain('Cấu hình dùng chung');
    expect(shared).toContain('Chưa được dùng trong kế hoạch bạn có quyền xem');
  });
  it('loads beyond the first server page so new records remain searchable and sortable', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ items: Array.from({ length: 200 }, (_, i) => ({ id: i + 1 })) }),
        ),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ items: [{ id: 201, assetCode: 'MOC-2' }] })),
      );
    vi.stubGlobal('fetch', fetchMock);
    const result = await requestList('runs');
    expect(result.items).toHaveLength(201);
    expect(fetchMock.mock.calls[1][0]).toContain('page[after]=200');
    expect(arrangeRows(result.items, { ...filters, search: 'MOC-2' })[0].id).toBe(201);
  });
  it('does not re-fetch unpaginated profile lists and fails a stalled cursor explicitly', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ items: [] })));
    vi.stubGlobal('fetch', fetchMock);
    expect((await requestList('profiles')).items).toHaveLength(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    fetchMock.mockImplementation(
      async () =>
        new Response(JSON.stringify({ items: Array.from({ length: 200 }, () => ({ id: 0 })) })),
    );
    await expect(requestList('runs')).rejects.toThrow('Không thể tải đầy đủ danh sách');
  });
});
