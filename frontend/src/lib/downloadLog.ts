import { apiFetch } from '@/lib/api';

// Phase 36B: the Reports page makes its CSV files in the browser (lib/exportCsv.ts),
// so the server never sees them. After each CSV, this records it in the
// Admin-only download history. Fire-and-forget: it never blocks or delays the
// download, and a failure is ignored (owner decision #2: downloads never break).
export interface ReportDownload {
  report: 'sales' | 'customers' | 'payments';
  range: string;
  from?: string;
  to?: string;
  method?: string;
  employeeId?: number;
  rowCount: number;
  totalAmount?: number;
}

export function logReportDownload(d: ReportDownload) {
  // exportToCsv makes no file for an empty report, so there is nothing to record.
  if (d.rowCount < 1) return;
  const body: ReportDownload = {
    report: d.report,
    range: d.range,
    rowCount: d.rowCount,
    ...(d.range === 'custom' && d.from && { from: d.from }),
    ...(d.range === 'custom' && d.to && { to: d.to }),
    ...(d.method && d.method !== 'all' && { method: d.method }),
    ...(d.employeeId && { employeeId: d.employeeId }),
    ...(d.totalAmount !== undefined && { totalAmount: Math.round(d.totalAmount * 100) / 100 }),
  };
  apiFetch('/reports/download-log', { method: 'POST', body: JSON.stringify(body), keepalive: true }).catch(() => {
    // Ignored on purpose: the CSV has already been downloaded.
  });
}
