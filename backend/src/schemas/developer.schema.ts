import { z } from 'zod';
import { reportRangeSchema } from './dashboard.schema';

// Phase 36A: Developer → Download History filters. from/to are instants (the page
// turns Today / 7 days / Custom into IST day boundaries before sending them).
export const downloadHistoryQuerySchema = z.object({
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  userId: z.coerce.number().int().positive().optional(),
  source: z
    .enum(['all', 'ORDERS', 'SALES_REPORT', 'CUSTOMERS_REPORT', 'PAYMENTS_REPORT', 'PARCEL_SUMMARY', 'ACTIVITY_LOG'])
    .default('all'),
  format: z.enum(['all', 'EXCEL', 'PDF', 'CSV']).default('all'),
  scope: z.enum(['all', 'ALL', 'TEAM', 'OWN']).default('all'),
  result: z.enum(['all', 'SUCCESS', 'FAILED', 'DENIED']).default('all'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export type DownloadHistoryQuery = z.infer<typeof downloadHistoryQuerySchema>;

// Phase 36C: Developer → Security & Login filters. userId = anyone involved
// (who did it, or whose account it was).
export const SECURITY_EVENT_FILTERS = [
  'LOGIN',
  'LOGOUT',
  'SESSION_REVOKED',
  'PASSWORD_CHANGED',
  'PASSWORD_RESET',
  'PASSWORD_RESET_REQUESTED',
  'ACCOUNT_CREATED',
  'ACCOUNT_EDITED',
  'ACCOUNT_APPROVED',
  'ACCOUNT_REJECTED',
  'ACCOUNT_SUSPENDED',
  'ACCOUNT_REACTIVATED',
  'STATUS_CHANGED',
  'ROLE_CHANGED',
  'PERMISSIONS_CHANGED',
  'TEAM_ADDED',
  'TEAM_REMOVED',
  'ACCOUNT_DELETED',
  'ACCOUNT_RESTORED',
  'ACCOUNT_PURGED',
] as const;

export const securityHistoryQuerySchema = z.object({
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  userId: z.coerce.number().int().positive().optional(),
  event: z.enum(['all', 'LOGINS', 'PASSWORDS', 'ACCOUNTS', ...SECURITY_EVENT_FILTERS]).default('all'),
  result: z.enum(['all', 'SUCCESS', 'FAILED', 'DENIED']).default('all'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export type SecurityHistoryQuery = z.infer<typeof securityHistoryQuerySchema>;

// Phase 36D: Developer → Employee Activity filters (the CSV export takes the
// same ones, without page / pageSize). userId = the person who did it.
export const activityQuerySchema = z.object({
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  userId: z.coerce.number().int().positive().optional(),
  area: z
    .enum(['all', 'ORDERS', 'CUSTOMERS', 'PRODUCTS', 'DOWNLOADS', 'SECURITY', 'TRASH', 'WHATSAPP_NOTIFICATIONS', 'WHATSAPP_CONSENT', 'WHATSAPP', 'OTHER'])
    .default('all'),
  result: z.enum(['all', 'SUCCESS', 'FAILED', 'DENIED']).default('all'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export type ActivityQuery = z.infer<typeof activityQuerySchema>;

// Phase 36B: the Reports page makes its CSV files in the browser, then reports
// the download here (POST /api/reports/download-log). Strict and bounded: only
// these fields are stored, never the file's contents. Anything that could not
// describe a real CSV is refused (400), so it never becomes a false record:
// an impossible or reversed date, dates without the custom period, or 0 rows
// (the page's Export CSV button is disabled when a report is empty).
const realYmd = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'must be YYYY-MM-DD')
  .refine((v) => {
    const d = new Date(`${v}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
  }, 'not a real date');

export const reportDownloadLogSchema = z
  .object({
    report: z.enum(['sales', 'customers', 'payments']),
    range: reportRangeSchema,
    from: realYmd.optional(),
    to: realYmd.optional(),
    method: z.enum(['CASH', 'UPI', 'BANK_TRANSFER', 'CARD', 'OTHER']).optional(),
    employeeId: z.number().int().positive().optional(),
    rowCount: z.number().int().min(1).max(1_000_000),
    // Can be negative: a payment reversal is its own (negative) Payment row.
    totalAmount: z.number().min(-1e12).max(1e12).optional(),
  })
  .strict()
  .refine((b) => b.range === 'custom' || (b.from === undefined && b.to === undefined), {
    message: 'from/to are only for the custom period',
    path: ['range'],
  })
  .refine((b) => !(b.from && b.to) || b.from <= b.to, { message: 'from is after to', path: ['from'] })
  .refine((b) => b.report === 'payments' || (b.method === undefined && b.employeeId === undefined), {
    message: 'method/employee filters exist only on the payments report',
    path: ['report'],
  });

export type ReportDownloadLog = z.infer<typeof reportDownloadLogSchema>;

// Phase 36F: Developer → Active Users. SIGNED_IN (default) = every sign-in not
// ended; ALL = including signed out / expired.
export const SESSION_STATUS_FILTERS = ['SIGNED_IN', 'ACTIVE', 'IDLE', 'OFFLINE', 'ENDED', 'ALL'] as const;
export const sessionsQuerySchema = z.object({
  status: z.enum(SESSION_STATUS_FILTERS).default('SIGNED_IN'),
  userId: z.coerce.number().int().positive().optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export type SessionsQuery = z.infer<typeof sessionsQuerySchema>;
