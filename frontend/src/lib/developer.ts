// Phase 36A (PHASE36_TODO.md): types and helpers for the Admin-only Developer section.
// All times are stored in UTC and shown in IST (Asia/Kolkata, no daylight saving).

export type DownloadFormat = 'EXCEL' | 'PDF' | 'CSV';
export type DownloadSource = 'ORDERS' | 'SALES_REPORT' | 'CUSTOMERS_REPORT' | 'PAYMENTS_REPORT' | 'PARCEL_SUMMARY';
export type DownloadResult = 'SUCCESS' | 'FAILED' | 'DENIED';
export type DownloadScope = 'ALL' | 'TEAM' | 'OWN';

export interface DownloadRow {
  id: number;
  createdAt: string;
  userId: number | null;
  actorName: string | null;
  actorRole: string | null;
  currentName: string | null;
  source: DownloadSource | null;
  format: DownloadFormat | null;
  recordId: string | null;
  orderNumber: string | null;
  result: DownloadResult | null;
  // ORDERS: dateFrom/dateTo/payment/district/delivery. Reports: range/from/to
  // (+ method/employeeId/employeeName for payments). Parcel summary: none.
  filters: Record<string, string | number | null> | null;
  dataScope: DownloadScope | null;
  rowCount: number | null;
  totalAmount: number | null;
  fileSizeBytes: number | null;
  durationMs: number | null;
  error: string | null;
  ip: string | null;
  forwardedFor: string | null;
  userAgent: string | null;
  device: string | null;
}

export interface DownloadListResponse {
  data: DownloadRow[];
  total: number;
  page: number;
  pageSize: number;
}

export interface DeveloperOverview {
  downloads: { today: number; last7Days: number; failedOrDenied7Days: number };
  recent: DownloadRow[];
}

const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

// Midnight IST of the given YYYY-MM-DD, as a UTC instant.
function istMidnight(ymd: string): number {
  const [y, m, d] = ymd.split('-').map(Number);
  return Date.UTC(y, m - 1, d) - IST_OFFSET_MS;
}

export function todayIstYmd(now = Date.now()): string {
  return new Date(now + IST_OFFSET_MS).toISOString().slice(0, 10);
}

export type DatePreset = 'today' | 'yesterday' | 'last7Days' | 'last30Days' | 'custom';

export const DATE_PRESETS: { value: DatePreset; label: string }[] = [
  { value: 'today', label: 'Today' },
  { value: 'yesterday', label: 'Yesterday' },
  { value: 'last7Days', label: 'Last 7 days' },
  { value: 'last30Days', label: 'Last 30 days' },
  { value: 'custom', label: 'Custom' },
];

// [from, to) as ISO instants, IST calendar days. Custom with a missing end is open.
export function presetRange(
  preset: DatePreset,
  customFrom: string,
  customTo: string,
  now = Date.now()
): { from?: string; to?: string } {
  const today = istMidnight(todayIstYmd(now));
  const iso = (ms: number) => new Date(ms).toISOString();
  switch (preset) {
    case 'today':
      return { from: iso(today), to: iso(today + DAY_MS) };
    case 'yesterday':
      return { from: iso(today - DAY_MS), to: iso(today) };
    case 'last7Days':
      return { from: iso(today - 6 * DAY_MS), to: iso(today + DAY_MS) };
    case 'last30Days':
      return { from: iso(today - 29 * DAY_MS), to: iso(today + DAY_MS) };
    case 'custom':
      return {
        ...(customFrom && { from: iso(istMidnight(customFrom)) }),
        ...(customTo && { to: iso(istMidnight(customTo) + DAY_MS) }),
      };
  }
}

export function formatIst(iso: string): string {
  return (
    new Date(iso).toLocaleString('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    }) + ' IST'
  );
}

// "2026-12-11" → "11 Dec 2026". Anything else is shown as sent.
export function formatYmd(value: string | null): string | null {
  if (!value) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (!m) return value;
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).toLocaleDateString('en-IN', {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

const str = (v: string | number | null | undefined) => (v === null || v === undefined ? null : String(v));

export function dateRangeText(f: DownloadRow['filters']): string {
  const from = formatYmd(str(f?.dateFrom));
  const to = formatYmd(str(f?.dateTo));
  if (from && to) return `${from} – ${to}`;
  if (from) return `From ${from}`;
  if (to) return `Until ${to}`;
  return 'All dates';
}

const cap = (raw: string | number | null | undefined) => {
  const v = str(raw);
  if (!v || v.toLowerCase() === 'all') return 'All';
  return v.charAt(0).toUpperCase() + v.slice(1);
};

export function filterText(f: DownloadRow['filters']) {
  return {
    payment: cap(f?.payment),
    district: cap(f?.district) === 'All' ? 'All' : str(f?.district)!,
    delivery: cap(f?.delivery),
  };
}

export const SCOPE_LABEL: Record<DownloadScope, string> = { ALL: 'All', TEAM: 'Team', OWN: 'Own' };
export const FORMAT_LABEL: Record<DownloadFormat, string> = { EXCEL: 'Excel', PDF: 'PDF', CSV: 'CSV' };
export const SOURCE_LABEL: Record<DownloadSource, string> = {
  ORDERS: 'Orders',
  SALES_REPORT: 'Sales report',
  CUSTOMERS_REPORT: 'Customers report',
  PAYMENTS_REPORT: 'Payments report',
  PARCEL_SUMMARY: 'Parcel summary',
};

// Same labels as the Reports page's period picker (Reports.tsx RANGE_OPTIONS).
const REPORT_RANGE_LABEL: Record<string, string> = {
  today: 'Today',
  yesterday: 'Yesterday',
  week: 'This Week',
  month: 'This Month',
  lastMonth: 'Last Month',
  custom: 'Custom Range',
};
const METHOD_LABEL: Record<string, string> = {
  CASH: 'Cash',
  UPI: 'UPI',
  BANK_TRANSFER: 'Bank Transfer',
  CARD: 'Card',
  OTHER: 'Other',
};

function reportPeriodText(f: DownloadRow['filters']): string {
  const range = str(f?.range);
  if (range === 'custom') {
    const from = formatYmd(str(f?.from));
    const to = formatYmd(str(f?.to));
    if (from && to) return `${from} – ${to}`;
    if (from) return `From ${from}`;
    if (to) return `Until ${to}`;
    return 'Custom Range (no dates)';
  }
  return (range && REPORT_RANGE_LABEL[range]) ?? range ?? 'Not recorded';
}

// The settings of one download as label/value pairs, for the table and details.
export function settingsItems(row: DownloadRow): { label: string; value: string }[] {
  const scope = { label: 'Data scope', value: row.dataScope ? SCOPE_LABEL[row.dataScope] : 'Not recorded' };
  switch (row.source) {
    case 'SALES_REPORT':
    case 'CUSTOMERS_REPORT':
      return [{ label: 'Period', value: reportPeriodText(row.filters) }, scope];
    case 'PAYMENTS_REPORT': {
      const method = str(row.filters?.method);
      const employee = str(row.filters?.employeeName) ?? str(row.filters?.employeeId);
      return [
        { label: 'Period', value: reportPeriodText(row.filters) },
        { label: 'Method', value: method ? (METHOD_LABEL[method] ?? method) : 'All' },
        { label: 'Employee', value: employee ?? 'All' },
        scope,
      ];
    }
    case 'PARCEL_SUMMARY':
      return [{ label: 'Order', value: row.orderNumber ?? (row.recordId ? `Order id ${row.recordId}` : 'Not recorded') }];
    default: {
      const f = filterText(row.filters);
      return [
        { label: 'Order date range', value: dateRangeText(row.filters) },
        { label: 'Payment', value: f.payment },
        { label: 'District', value: f.district },
        { label: 'Delivery', value: f.delivery },
        scope,
      ];
    }
  }
}

export function downloadName(row: DownloadRow): string {
  const what = row.source ? SOURCE_LABEL[row.source] : 'Download';
  return row.format ? `${what} · ${FORMAT_LABEL[row.format]}` : what;
}
export const RESULT_LABEL: Record<DownloadResult, string> = { SUCCESS: 'Success', FAILED: 'Failed', DENIED: 'Denied' };

export function roleLabel(role: string | null): string {
  if (!role) return 'No role';
  return role.charAt(0) + role.slice(1).toLowerCase();
}

export function formatRupees(amount: number | null): string | null {
  if (amount === null) return null;
  return '₹' + amount.toLocaleString('en-IN', { maximumFractionDigits: 2 });
}

export function formatBytes(bytes: number | null): string | null {
  if (bytes === null) return null;
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
