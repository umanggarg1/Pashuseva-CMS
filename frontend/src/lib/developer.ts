import { PERMISSION_MODULES } from './permissions';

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
  // Phase 36C
  security: { loginsToday: number; failedLogins7Days: number; accountChanges7Days: number };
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

// ── Phase 36C: Security & Login history ─────────────────────────────────────


export type SecurityEvent =
  | 'LOGIN'
  | 'PASSWORD_CHANGED'
  | 'PASSWORD_RESET'
  | 'PASSWORD_RESET_REQUESTED'
  | 'ACCOUNT_CREATED'
  | 'ACCOUNT_EDITED'
  | 'ACCOUNT_APPROVED'
  | 'ACCOUNT_REJECTED'
  | 'ACCOUNT_SUSPENDED'
  | 'ACCOUNT_REACTIVATED'
  | 'STATUS_CHANGED'
  | 'ROLE_CHANGED'
  | 'PERMISSIONS_CHANGED'
  | 'TEAM_ADDED'
  | 'TEAM_REMOVED'
  | 'ACCOUNT_DELETED'
  | 'ACCOUNT_RESTORED'
  | 'ACCOUNT_PURGED';

export interface SecurityRow {
  id: number;
  createdAt: string;
  event: SecurityEvent | null;
  action: string;
  result: DownloadResult | null;
  reason: string | null;
  userId: number | null;
  actorName: string | null;
  actorRole: string | null;
  currentName: string | null;
  targetUserId: number | null;
  targetName: string | null;
  targetEmail: string | null;
  targetRole: string | null;
  targetDeleted: boolean;
  // The email typed on the sign-in / forgot-password form.
  email: string | null;
  details: Record<string, unknown> | null;
  error: string | null;
  ip: string | null;
  forwardedFor: string | null;
  userAgent: string | null;
  device: string | null;
  // Account deletions recorded before 36C (no IP or device).
  beforeHistory: boolean;
}

export interface SecurityListResponse {
  data: SecurityRow[];
  total: number;
  page: number;
  pageSize: number;
}

export const EVENT_LABEL: Record<SecurityEvent, string> = {
  LOGIN: 'Sign-in',
  PASSWORD_CHANGED: 'Password changed',
  PASSWORD_RESET: 'Password reset by link',
  PASSWORD_RESET_REQUESTED: 'Password reset requested',
  ACCOUNT_CREATED: 'Account created',
  ACCOUNT_EDITED: 'Name / email edited',
  ACCOUNT_APPROVED: 'Account approved',
  ACCOUNT_REJECTED: 'Account rejected',
  ACCOUNT_SUSPENDED: 'Account suspended',
  ACCOUNT_REACTIVATED: 'Account reactivated',
  STATUS_CHANGED: 'Activated / deactivated',
  ROLE_CHANGED: 'Role changed',
  PERMISSIONS_CHANGED: 'Permissions changed',
  TEAM_ADDED: 'Added to a Manager’s team',
  TEAM_REMOVED: 'Removed from a Manager’s team',
  ACCOUNT_DELETED: 'Moved to Trash',
  ACCOUNT_RESTORED: 'Restored from Trash',
  ACCOUNT_PURGED: 'Permanently deleted',
};

// The Event filter: three groups, then every single event.
export const EVENT_FILTER_OPTIONS: { value: string; label: string }[] = [
  { value: 'all', label: 'All events' },
  { value: 'LOGINS', label: 'Sign-ins' },
  { value: 'PASSWORDS', label: 'Passwords' },
  { value: 'ACCOUNTS', label: 'Account & permission changes' },
  ...(Object.keys(EVENT_LABEL) as SecurityEvent[])
    .filter((e) => e !== 'LOGIN')
    .map((e) => ({ value: e, label: `· ${EVENT_LABEL[e]}` })),
];

export const REASON_LABEL: Record<string, string> = {
  UNKNOWN_EMAIL: 'No account with this email',
  WRONG_PASSWORD: 'Wrong password',
  ACCOUNT_DELETED: 'Account is in Trash',
  ACCOUNT_INACTIVE: 'Account is deactivated',
  ACCOUNT_SUSPENDED: 'Account is suspended',
  ACCOUNT_REJECTED: 'Account was rejected',
  WRONG_CURRENT_PASSWORD: 'Current password was wrong',
  INVALID_RESET_LINK: 'Reset link invalid or expired',
  NO_PERMISSION: 'Not allowed for this user',
};

export function eventName(row: SecurityRow): string {
  return row.event ? EVENT_LABEL[row.event] : row.action;
}

const PERMISSION_LABEL: Record<string, string> = Object.fromEntries(
  PERMISSION_MODULES.flatMap((m) => m.permissions.map((p) => [p.value, `${m.label}: ${p.label}`]))
);
const EXTRA_PERMISSION_LABEL: Record<string, string> = {
  'employee:manage-permissions': 'Employees: Manage permissions',
  'message:manage': 'WhatsApp: Manage messaging',
  'message:resend': 'WhatsApp: Resend',
};
export const permissionLabel = (p: string) => PERMISSION_LABEL[p] ?? EXTRA_PERMISSION_LABEL[p] ?? p;

const DETAIL_LABEL: Record<string, string> = {
  name: 'Name',
  email: 'Email',
  role: 'Role',
  requestedRole: 'Role asked for',
  status: 'Status',
  customerDataScope: 'Customer data scope',
  orderDataScope: 'Order data scope',
  permissions: 'Permissions given',
  added: 'Permissions added',
  removed: 'Permissions removed',
  managerName: 'Manager',
  trashUntil: 'In Trash until',
  why: 'Reason',
};

const ENUM_LABEL: Record<string, string> = {
  ADMIN: 'Admin',
  MANAGER: 'Manager',
  EMPLOYEE: 'Employee',
  ACTIVE: 'Active',
  PENDING: 'Pending',
  INACTIVE: 'Inactive',
  SUSPENDED: 'Suspended',
  REJECTED: 'Rejected',
  ALL: 'All',
  ASSIGNED: 'Assigned only',
};

function detailValue(key: string, v: unknown): string {
  if (v === null || v === undefined || v === '') return key.endsWith('DataScope') ? 'Default' : 'None';
  if (Array.isArray(v)) {
    if (v.length === 0) return 'None';
    return v.map((p) => (key === 'permissions' || key === 'added' || key === 'removed' ? permissionLabel(String(p)) : String(p))).join(', ');
  }
  if (key === 'trashUntil' && typeof v === 'string') return formatIst(v);
  if (typeof v === 'string') return ENUM_LABEL[v] ?? v;
  return String(v);
}

// What changed, as label/value pairs ({ from, to } becomes "from → to").
export function securityDetailItems(row: SecurityRow): { label: string; value: string }[] {
  const d = row.details;
  if (!d) return [];
  const items: { label: string; value: string }[] = [];
  for (const [key, v] of Object.entries(d)) {
    if (key === 'managerId' && d.managerName) continue;
    // An empty added / removed list says nothing.
    if ((key === 'added' || key === 'removed') && Array.isArray(v) && v.length === 0) continue;
    const label = DETAIL_LABEL[key] ?? (key === 'managerId' ? 'Manager id' : key);
    if (v && typeof v === 'object' && !Array.isArray(v) && 'from' in v && 'to' in v) {
      const c = v as { from: unknown; to: unknown };
      items.push({ label, value: `${detailValue(key, c.from)} → ${detailValue(key, c.to)}` });
    } else {
      items.push({ label, value: detailValue(key, v) });
    }
  }
  return items;
}

// One line for the table.
export function securitySummary(row: SecurityRow): string {
  if (row.reason) return REASON_LABEL[row.reason] ?? row.reason;
  const items = securityDetailItems(row);
  if (items.length === 0) {
    if (row.event === 'ACCOUNT_EDITED' || row.event === 'PERMISSIONS_CHANGED') return 'No change';
    return '';
  }
  return items
    .slice(0, 2)
    .map((i) => `${i.label}: ${i.value}`)
    .join(' · ') + (items.length > 2 ? ' …' : '');
}

// "Done by" for the table: the signed-in user, else the email typed on the form.
export function actorText(r: SecurityRow): { name: string; sub: string } {
  if (r.actorName) return { name: r.actorName, sub: r.actorRole ? roleLabel(r.actorRole) : '' };
  if (r.email) return { name: r.email, sub: 'Email typed' };
  return { name: 'Unknown', sub: r.beforeHistory ? 'Automatic' : 'Not signed in' };
}
