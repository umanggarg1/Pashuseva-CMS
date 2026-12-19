import type { Request } from 'express';
import prisma from '../lib/prisma';
import { Prisma } from '../generated/prisma/client';
import logger from '../logger';

// Phase 36A/36B (PHASE36_TODO.md section 2): one AuditLog row per download
// attempt, with module 'DOWNLOAD'. Writing the row never blocks or breaks the
// download (owner decision #2): any failure here is only a server-log warning.

export const DOWNLOAD_MODULE = 'DOWNLOAD';

// What was downloaded. ORDERS = the Orders page Excel/PDF export (36A).
export type DownloadSource =
  | 'ORDERS'
  | 'SALES_REPORT'
  | 'CUSTOMERS_REPORT'
  | 'PAYMENTS_REPORT'
  | 'PARCEL_SUMMARY'
  // Phase 36D: Developer → Employee Activity → Export CSV.
  | 'ACTIVITY_LOG';
export type DownloadFormat = 'EXCEL' | 'PDF' | 'CSV';
export type DownloadResult = 'SUCCESS' | 'FAILED' | 'DENIED';
// The downloader's effective Data Scope (utils/dataScope.ts): ALL = everything,
// TEAM = a Manager's team, OWN = an Employee's assigned records.
export type DownloadScope = 'ALL' | 'TEAM' | 'OWN';

// The stored `action` text per (source, format). The 36A order texts must stay
// exactly as they are: rows already in production use them.
export const DOWNLOAD_ACTIONS: Record<DownloadSource, Partial<Record<DownloadFormat, string>>> = {
  ORDERS: { EXCEL: 'Downloaded orders (Excel)', PDF: 'Downloaded orders (PDF)' },
  SALES_REPORT: { CSV: 'Downloaded sales report (CSV)' },
  CUSTOMERS_REPORT: { CSV: 'Downloaded customers report (CSV)' },
  PAYMENTS_REPORT: { CSV: 'Downloaded payments report (CSV)' },
  PARCEL_SUMMARY: { PDF: 'Opened parcel summary (PDF)' },
  ACTIVITY_LOG: { CSV: 'Downloaded activity log (CSV)' },
};

export const ACTION_INFO: Record<string, { source: DownloadSource; format: DownloadFormat }> = Object.fromEntries(
  Object.entries(DOWNLOAD_ACTIONS).flatMap(([source, byFormat]) =>
    Object.entries(byFormat).map(([format, action]) => [
      action,
      { source: source as DownloadSource, format: format as DownloadFormat },
    ])
  )
);

type ActingUser = NonNullable<Request['user']>;

export function effectiveOrderScope(user: Pick<ActingUser, 'role' | 'orderDataScope'>): DownloadScope {
  if (user.role === 'ADMIN' || user.orderDataScope === 'ALL') return 'ALL';
  return user.role === 'MANAGER' ? 'TEAM' : 'OWN';
}

export function effectiveCustomerScope(user: Pick<ActingUser, 'role' | 'customerDataScope'>): DownloadScope {
  if (user.role === 'ADMIN' || user.customerDataScope === 'ALL') return 'ALL';
  return user.role === 'MANAGER' ? 'TEAM' : 'OWN';
}

const MAX_TEXT = 300;
export const clip = (v: unknown): string | null => {
  if (typeof v !== 'string') return null;
  const t = v.trim();
  return t === '' ? null : t.slice(0, MAX_TEXT);
};

// Order export filters exactly as the request sent them (the export dialog sends
// the dates as YYYY-MM-DD). Kept raw, so a FAILED row still shows what was asked for.
export function requestedFilters(query: Request['query']) {
  return {
    dateFrom: clip(query.dateFrom),
    dateTo: clip(query.dateTo),
    payment: clip(query.payment) ?? 'all',
    district: clip(query.district) ?? 'all',
    delivery: clip(query.delivery) ?? 'all',
  };
}

// Behind Vercel's /api rewrite and Render's proxy, req.ip (trust proxy 1) is a
// proxy address. The left-most X-Forwarded-For entry is the employee (confirmed in
// production 2026-12-18: client → Vercel/AWS → Render/Cloudflare → internal).
// The whole chain is kept in meta for checking.
export function clientIp(req: Request): { ip: string | null; forwardedFor: string | null } {
  const xff = req.headers['x-forwarded-for'];
  const chain = clip(Array.isArray(xff) ? xff.join(', ') : xff);
  const first = chain?.split(',')[0]?.trim();
  return { ip: clip(first) ?? clip(req.ip), forwardedFor: chain };
}

export interface DownloadLogInput {
  req: Request;
  source: DownloadSource;
  format: DownloadFormat;
  result: DownloadResult;
  // What the user chose. For ORDERS, the export filters; for reports, the period
  // and report filters. Plain JSON, stored as-is.
  filters?: Prisma.InputJsonObject;
  dataScope?: DownloadScope;
  recordId?: string;
  rowCount?: number;
  totalAmount?: number;
  fileSizeBytes?: number;
  durationMs?: number;
  error?: string;
  extra?: Prisma.InputJsonObject;
}

export async function recordDownload(input: DownloadLogInput): Promise<void> {
  const { req } = input;
  try {
    if (!req.user) return;
    const action = DOWNLOAD_ACTIONS[input.source][input.format];
    if (!action) throw new Error(`no download action for ${input.source}/${input.format}`);
    const actor = await prisma.user.findUnique({
      where: { id: req.user.id },
      select: { name: true, email: true, role: true },
    });
    const { ip, forwardedFor } = clientIp(req);
    const meta: Prisma.InputJsonValue = {
      source: input.source,
      format: input.format,
      ...(input.filters && { filters: input.filters }),
      ...(input.dataScope && { dataScope: input.dataScope }),
      ...(input.rowCount !== undefined && { rowCount: input.rowCount }),
      ...(input.totalAmount !== undefined && { totalAmount: input.totalAmount }),
      ...(input.fileSizeBytes !== undefined && { fileSizeBytes: input.fileSizeBytes }),
      ...(input.durationMs !== undefined && { durationMs: input.durationMs }),
      ...(input.error && { error: input.error.slice(0, MAX_TEXT) }),
      ...(forwardedFor && { forwardedFor }),
      ...input.extra,
    };
    await prisma.auditLog.create({
      data: {
        userId: req.user.id,
        action,
        module: DOWNLOAD_MODULE,
        result: input.result,
        recordId: input.recordId ?? null,
        meta,
        ip,
        userAgent: clip(req.headers['user-agent']),
        actorName: actor?.name ?? actor?.email ?? null,
        actorRole: actor?.role ?? req.user.role ?? null,
      },
    });
  } catch (err) {
    logger.warn('[download-log] could not record a download; the download was not blocked', err);
  }
}

// Shorthand for the order Excel/PDF export (36A): filters from the query string,
// order Data Scope.
export function recordOrderExport(
  req: Request,
  format: 'EXCEL' | 'PDF',
  result: DownloadResult,
  details: Pick<DownloadLogInput, 'rowCount' | 'totalAmount' | 'fileSizeBytes' | 'durationMs' | 'error'> = {}
) {
  return recordDownload({
    req,
    source: 'ORDERS',
    format,
    result,
    filters: requestedFilters(req.query),
    dataScope: req.user ? effectiveOrderScope(req.user) : undefined,
    ...details,
  });
}
