import { number, text } from './api';
import type { Row } from './api';

export const contextualTabs = [
  'profiles',
  'plans',
  'runs',
  'workflow-reports',
  'findings',
  'tickets',
];
export type ListOrder = 'newest' | 'oldest' | 'asset';
export function scanSources(row: Row): Row[] {
  return Array.isArray(row.scanSources) ? (row.scanSources as Row[]) : [];
}
export function assetLabel(row: Row): string {
  return [text(row, 'assetCode'), text(row, 'assetName')].filter(Boolean).join(' · ');
}
export function sourceLabel(source: Row): string {
  return [
    source.scopeVersionNo ? `Phạm vi v${source.scopeVersionNo}` : '',
    source.planCode ? `${source.planCode} · kế hoạch v${source.planVersionNo}` : '',
    source.runCode,
    source.profileCode ? `${source.profileCode} · cấu hình v${source.profileVersionNo}` : '',
  ]
    .filter(Boolean)
    .join(' / ');
}
export function scopeOptions(rows: Row[], assetId: string): { value: string; label: string }[] {
  const scopes = new Map<string, { version: number; asset: string }>();
  for (const row of rows)
    for (const source of scanSources(row)) {
      if (assetId && String(source.assetId) !== assetId) continue;
      if (source.scopeId)
        scopes.set(String(source.scopeId), {
          version: number(source, 'scopeVersionNo'),
          asset: assetLabel(source),
        });
    }
  return [...scopes]
    .sort((a, b) => a[1].asset.localeCompare(b[1].asset, 'vi') || b[1].version - a[1].version)
    .map(([value, scope]) => ({
      value,
      label: assetId
        ? `Phạm vi v${scope.version} (#${value})`
        : `Phạm vi v${scope.version} · ${scope.asset} (#${value})`,
    }));
}
export function arrangeRows(
  rows: Row[],
  filters: { search: string; assetId: string; scopeId: string; status: string; order: ListOrder },
): Row[] {
  const query = filters.search.trim().toLocaleLowerCase('vi-VN');
  const filtered = rows.filter((row) => {
    const sources = scanSources(row);
    // Asset and revision must match the same source, especially for reusable profiles.
    const linked = sources.some(
      (source) =>
        (!filters.assetId || String(source.assetId) === filters.assetId) &&
        (!filters.scopeId || String(source.scopeId) === filters.scopeId),
    );
    if (
      (filters.assetId || filters.scopeId) &&
      !linked &&
      !(filters.assetId && !filters.scopeId && String(row.assetId) === filters.assetId)
    )
      return false;
    if (filters.status && ![row.status, row.scanStatus, row.reportStatus].includes(filters.status))
      return false;
    return (
      !query ||
      JSON.stringify(row).toLocaleLowerCase('vi-VN').includes(query) ||
      sources.some((source) => sourceLabel(source).toLocaleLowerCase('vi-VN').includes(query))
    );
  });
  return filtered.sort((a, b) => {
    if (filters.order === 'asset') {
      const compare = (assetLabel(a) || assetLabel(scanSources(a)[0] || {})).localeCompare(
        assetLabel(b) || assetLabel(scanSources(b)[0] || {}),
        'vi',
        { numeric: true },
      );
      if (compare) return compare;
    }
    return filters.order === 'oldest'
      ? number(a, 'id') - number(b, 'id')
      : number(b, 'id') - number(a, 'id');
  });
}
