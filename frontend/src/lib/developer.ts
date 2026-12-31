import { PERMISSION_MODULES } from './permissions';

// Phase 36A (PHASE36_TODO.md): types and helpers for the Admin-only Developer section.
// All times are stored in UTC and shown in IST (Asia/Kolkata, no daylight saving).

export type DownloadFormat = 'EXCEL' | 'PDF' | 'CSV';
export type DownloadSource =
  | 'ORDERS'
  | 'SALES_REPORT'
  | 'CUSTOMERS_REPORT'
  | 'PAYMENTS_REPORT'
  | 'PARCEL_SUMMARY'
  | 'ACTIVITY_LOG';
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
  // Phase 36F
  sessions: { activeNow: number };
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
  ACTIVITY_LOG: 'Activity log',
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
    case 'ACTIVITY_LOG': {
      // Phase 36D: the Employee Activity filters used for the export.
      const f = row.filters ?? {};
      const from = str(f.from);
      const to = str(f.to);
      const period =
        from || to
          ? `${from ? formatIst(from) : 'start'} – ${to ? formatIst(new Date(new Date(to).getTime() - 1).toISOString()) : 'now'}`
          : 'All dates';
      const area = str(f.area);
      const result = str(f.result);
      return [
        { label: 'Period', value: period },
        { label: 'Person', value: str(f.userName) ?? (str(f.userId) ? `Employee #${str(f.userId)}` : 'Everyone') },
        { label: 'Area', value: area && area !== 'all' ? (AREA_LABEL[area as ActivityArea] ?? area) : 'All areas' },
        { label: 'Result', value: result && result !== 'all' ? (RESULT_LABEL[result as DownloadResult] ?? result) : 'All results' },
      ];
    }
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
  | 'LOGOUT'
  | 'SESSION_REVOKED'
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
  LOGOUT: 'Signed out',
  SESSION_REVOKED: 'Signed out by Admin',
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
  // Phase 36F
  scope: 'Signed out',
  device: 'Signed-out device',
  deviceIp: 'Signed-out device IP address',
  devicesSignedOut: 'Devices signed out',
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
  // Phase 36F
  ONE_DEVICE: 'One device',
  ALL_DEVICES: 'All devices',
  ALL_OTHER_DEVICES: 'All other devices (own account)',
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

// ── Phase 36D: Employee Activity ────────────────────────────────────────────

export type ActivityArea =
  | 'ORDERS'
  | 'CUSTOMERS'
  | 'PRODUCTS'
  | 'DOWNLOADS'
  | 'SECURITY'
  | 'TRASH'
  | 'WHATSAPP_NOTIFICATIONS'
  | 'WHATSAPP_CONSENT'
  | 'WHATSAPP'
  | 'OTHER';

export const AREA_LABEL: Record<ActivityArea, string> = {
  ORDERS: 'Orders',
  CUSTOMERS: 'Customers',
  PRODUCTS: 'Products',
  DOWNLOADS: 'Downloads',
  SECURITY: 'Sign-in & security',
  TRASH: 'Trash',
  // Owner, 2026-12-31: three WhatsApp areas, shown together in the filter.
  WHATSAPP_NOTIFICATIONS: 'WhatsApp notifications',
  WHATSAPP_CONSENT: 'WhatsApp consent',
  WHATSAPP: 'WhatsApp admin',
  OTHER: 'Other',
};

export interface ActivityRecord {
  type: 'order' | 'customer' | 'product' | 'employee';
  id: number;
  label: string;
  state: 'ACTIVE' | 'IN_TRASH' | 'DELETED';
  link: string | null;
}

export interface ActivityRow {
  key: string;
  area: ActivityArea;
  id: number;
  createdAt: string;
  userId: number | null;
  actorName: string | null;
  actorRole: string | null;
  // true: name/role stored when it happened (downloads, security); false: current.
  actorAtTheTime: boolean;
  actorDeleted: boolean;
  // An automatic WhatsApp step (sent / delivered / read …): whose message it was.
  creditedToId: number | null;
  creditedToName: string | null;
  what: string;
  record: ActivityRecord | null;
  details: Record<string, unknown> | null;
  // A permanently deleted customer's personal details are not shown.
  detailsHidden: boolean;
  result: DownloadResult | null;
  ip: string | null;
  device: string | null;
}

export interface ActivityListResponse {
  data: ActivityRow[];
  total: number;
  page: number;
  pageSize: number;
}

const ACTIVITY_DETAIL_LABEL: Record<string, string> = {
  change: 'Change',
  from: 'From',
  to: 'To',
  source: 'Source',
  format: 'Format',
  filters: 'Settings',
  dataScope: 'Data scope',
  rowCount: 'Rows',
  totalAmount: 'Total amount',
  fileSizeBytes: 'File size',
  durationMs: 'Time taken (ms)',
  orderNumber: 'Order',
  customerName: 'Customer',
  productName: 'Product',
  expiresAt: 'In Trash until',
  reason: 'Reason',
  event: 'Event',
  email: 'Email typed',
  details: 'What changed',
  error: 'Error',
  type: 'Message type',
  messageId: 'Message id',
  before: 'Before',
  after: 'After',
  wasPaused: 'Was paused',
  updated: 'Updated',
  decision: 'Decision',
  matching: 'Matching rows',
  truncated: 'Cut at 10,000 rows',
};

function activityValue(v: unknown): string {
  if (v === null || v === undefined || v === '') return '—';
  if (Array.isArray(v)) return v.length ? v.map(activityValue).join(', ') : 'None';
  if (typeof v === 'object') {
    const o = v as Record<string, unknown>;
    // A first value (nothing before) shows just the new value.
    if ('from' in o && 'to' in o) {
      if (o.from === null || o.from === undefined || o.from === '') return activityValue(o.to);
      return `${activityValue(o.from)} → ${activityValue(o.to)}`;
    }
    return Object.entries(o)
      .map(([k, x]) => `${ACTIVITY_DETAIL_LABEL[k] ?? k}: ${activityValue(x)}`)
      .join(' · ');
  }
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  return String(v);
}

// The stored details as label/value pairs (ids that only point at the record are skipped).
export function activityDetailItems(row: ActivityRow): { label: string; value: string }[] {
  if (!row.details) return [];
  return Object.entries(row.details)
    .filter(([k]) => !['orderId', 'customerId', 'productId'].includes(k))
    .map(([k, v]) => ({ label: ACTIVITY_DETAIL_LABEL[k] ?? k, value: activityValue(v) }));
}

// One line for the table: the change for order edits, else the first detail.
export function activitySummary(row: ActivityRow): string {
  const items = activityDetailItems(row);
  const change = items.find((i) => i.label === 'Change');
  if (change) return change.value;
  if (row.area === 'SECURITY' && row.details?.reason) return REASON_LABEL[String(row.details.reason)] ?? String(row.details.reason);
  if (row.area === 'DOWNLOADS' && row.details?.rowCount !== undefined) return `${row.details.rowCount} rows`;
  return '';
}

export function activityActor(row: ActivityRow): { name: string; sub: string } {
  if (row.actorName) {
    const role = row.actorRole ? roleLabel(row.actorRole) : '';
    return { name: row.actorName, sub: role ? (row.actorAtTheTime ? role : `${role} (current)`) : '' };
  }
  if (row.area === 'WHATSAPP_NOTIFICATIONS') {
    return { name: 'Automatic (WhatsApp)', sub: row.creditedToName ? `for ${row.creditedToName}` : '' };
  }
  return { name: row.area === 'SECURITY' ? 'Not signed in' : 'System', sub: '' };
}

export const RECORD_STATE_LABEL: Record<ActivityRecord['state'], string> = {
  ACTIVE: '',
  IN_TRASH: 'In Trash',
  DELETED: 'Permanently deleted',
};

// ── Phase 36E: System Information and Database & Storage (read-only) ─────────

export interface SystemInfo {
  checkedAt: string;
  server: {
    commit: string | null;
    branch: string | null;
    environment: string | null;
    startedAt: string;
    uptimeSeconds: number;
    nodeVersion: string;
  };
  database: {
    version: string | null;
    pingMs: number;
    migrations: { total: number; applied: number };
    latestMigration: { name: string; finishedAt: string | null } | null;
  };
  whatsapp: {
    sendingEnabled: boolean;
    provider: string | null;
    orderConfirmation: boolean;
    statusUpdate: boolean;
  };
}

export type LogRetention = 'TWO_YEARS' | 'KEPT' | 'KEPT_BUSINESS' | 'KEPT_WHATSAPP' | 'SESSIONS_30_DAYS';

export interface DatabaseInfo {
  checkedAt: string;
  sizeBytes: number;
  limitBytes: number;
  tables: { name: string; rows: number; dataBytes: number; indexBytes: number; totalBytes: number }[];
  logs: { key: string; label: string; rows: number; oldest: string | null; retention: LogRetention }[];
  cleanup: { retentionYears: number; pastLimit: number; lastCheckedAt: string | null };
}

export const RETENTION_LABEL: Record<LogRetention, string> = {
  TWO_YEARS: 'Kept 2 years, then deleted by the daily clean-up',
  KEPT: 'Kept (not cleaned up)',
  KEPT_BUSINESS: 'Kept (business history, never cleaned up)',
  KEPT_WHATSAPP: 'Kept (not cleaned up)',
  SESSIONS_30_DAYS: 'Deleted by the daily clean-up 30 days after sign-out or expiry',
};

/** Frontend build info, set by vite.config.ts at build time (Vercel's commit). */
export const FRONTEND_BUILD = { commit: __APP_COMMIT__, builtAt: __APP_BUILD_TIME__ };

export function shortCommit(sha: string | null): string {
  return sha ? sha.slice(0, 7) : 'Unknown';
}

export function uptimeText(seconds: number): string {
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (d > 0) return `${d} d ${h} h`;
  if (h > 0) return `${h} h ${m} min`;
  return `${m} min`;
}

/** Bytes as KB / MB / GB (database sizes). */
export function sizeText(bytes: number): string {
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  return formatBytes(bytes) ?? '';
}

// ── Phase 36F: Active Users ─────────────────────────────────────────────────

export type SessionStatus = 'ACTIVE' | 'IDLE' | 'OFFLINE' | 'ENDED';

export interface SessionRow {
  id: string;
  userId: number;
  name: string;
  email: string;
  role: string | null;
  userDeleted: boolean;
  signedInAt: string;
  lastSeenAt: string;
  expiresAt: string;
  ip: string | null;
  // Set only when the latest request came from a different IP.
  lastIp: string | null;
  userAgent: string | null;
  device: string | null;
  // Signed in before Phase 36F (sign-in time from the old token).
  beforeTracking: boolean;
  status: SessionStatus;
  endedAt: string | null;
  endReason: 'LOGOUT' | 'ADMIN' | 'PASSWORD_CHANGED' | 'ACCOUNT_BLOCKED' | 'EXPIRED' | null;
  endedByName: string | null;
  // The Admin's own current sign-in (no sign-out button).
  current: boolean;
}

export interface SessionListResponse {
  data: SessionRow[];
  total: number;
  page: number;
  pageSize: number;
}

export const SESSION_STATUS_LABEL: Record<SessionStatus, string> = {
  ACTIVE: 'Active',
  IDLE: 'Idle',
  OFFLINE: 'Offline',
  ENDED: 'Signed out',
};

export const SESSION_STATUS_HINT: Record<SessionStatus, string> = {
  ACTIVE: 'Used in the last 5 minutes',
  IDLE: 'Last used 5–30 minutes ago',
  OFFLINE: 'Not used for over 30 minutes, still signed in',
  ENDED: 'Signed out or expired',
};

export const SESSION_FILTER_OPTIONS: { value: string; label: string }[] = [
  { value: 'SIGNED_IN', label: 'Everyone signed in' },
  { value: 'ACTIVE', label: 'Active' },
  { value: 'IDLE', label: 'Idle' },
  { value: 'OFFLINE', label: 'Offline' },
  { value: 'ENDED', label: 'Signed out / ended' },
  { value: 'ALL', label: 'All, including ended' },
];

export const END_REASON_LABEL: Record<NonNullable<SessionRow['endReason']>, string> = {
  LOGOUT: 'Signed out',
  ADMIN: 'Signed out by Admin',
  PASSWORD_CHANGED: 'Password changed or reset',
  ACCOUNT_BLOCKED: 'Account suspended, deactivated, rejected or deleted',
  EXPIRED: 'Sign-in expired (7 days)',
};

/** "3 min ago", "2 h ago", "4 days ago". */
export function timeAgo(iso: string, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (s < 60) return 'just now';
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.floor(h / 24);
  return `${d} day${d === 1 ? '' : 's'} ago`;
}
