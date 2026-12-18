// Phase 36A (PHASE36_TODO.md): types and helpers for the Admin-only Developer section.
// All times are stored in UTC and shown in IST (Asia/Kolkata, no daylight saving).

export type DownloadFormat = 'EXCEL' | 'PDF';
export type DownloadResult = 'SUCCESS' | 'FAILED' | 'DENIED';
export type DownloadScope = 'ALL' | 'TEAM' | 'OWN';

export interface DownloadRow {
  id: number;
  createdAt: string;
  userId: number | null;
  actorName: string | null;
  actorRole: string | null;
  currentName: string | null;
  format: DownloadFormat | null;
  result: DownloadResult | null;
  filters: {
    dateFrom: string | null;
    dateTo: string | null;
    payment: string | null;
    district: string | null;
    delivery: string | null;
  } | null;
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

export function dateRangeText(f: DownloadRow['filters']): string {
  const from = formatYmd(f?.dateFrom ?? null);
  const to = formatYmd(f?.dateTo ?? null);
  if (from && to) return `${from} – ${to}`;
  if (from) return `From ${from}`;
  if (to) return `Until ${to}`;
  return 'All dates';
}

const cap = (v: string | null | undefined) => {
  if (!v || v.toLowerCase() === 'all') return 'All';
  return v.charAt(0).toUpperCase() + v.slice(1);
};

export function filterText(f: DownloadRow['filters']) {
  return {
    payment: cap(f?.payment),
    district: f?.district && f.district.toLowerCase() !== 'all' ? f.district : 'All',
    delivery: cap(f?.delivery),
  };
}

export const SCOPE_LABEL: Record<DownloadScope, string> = { ALL: 'All', TEAM: 'Team', OWN: 'Own' };
export const FORMAT_LABEL: Record<DownloadFormat, string> = { EXCEL: 'Excel', PDF: 'PDF' };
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
