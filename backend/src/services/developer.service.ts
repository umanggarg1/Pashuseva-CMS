import prisma from '../lib/prisma';
import { Prisma } from '../generated/prisma/client';
import {
  ACTION_INFO,
  DOWNLOAD_ACTIONS,
  DOWNLOAD_MODULE,
  type DownloadFormat,
  type DownloadSource,
} from './downloadLog.service';
import type { DownloadHistoryQuery } from '../schemas/developer.schema';

// Phase 36A (PHASE36_TODO.md): read-only queries for the Admin-only Developer
// section. Nothing here writes, edits or deletes a log row.

const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;

// Start of today in IST (no daylight saving), as a UTC instant.
export function startOfTodayIst(now = new Date()): Date {
  const ist = new Date(now.getTime() + IST_OFFSET_MS);
  ist.setUTCHours(0, 0, 0, 0);
  return new Date(ist.getTime() - IST_OFFSET_MS);
}

// A short "Chrome · Windows · Desktop" from the stored User-Agent. Best effort:
// the raw User-Agent is also returned for the details view.
export function describeUserAgent(ua: string | null): string | null {
  if (!ua) return null;
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /OPR\/|Opera/.test(ua)
      ? 'Opera'
      : /SamsungBrowser\//.test(ua)
        ? 'Samsung Internet'
        : /Firefox\/|FxiOS\//.test(ua)
          ? 'Firefox'
          : /Chrome\/|CriOS\//.test(ua)
            ? 'Chrome'
            : /Safari\//.test(ua)
              ? 'Safari'
              : 'Other browser';
  const os = /Android/.test(ua)
    ? 'Android'
    : /iPhone|iPad|iPod/.test(ua)
      ? 'iOS'
      : /Windows/.test(ua)
        ? 'Windows'
        : /Mac OS X|Macintosh/.test(ua)
          ? 'macOS'
          : /Linux/.test(ua)
            ? 'Linux'
            : 'Other OS';
  const device = /iPad|Tablet/.test(ua) ? 'Tablet' : /Mobi|Android|iPhone/.test(ua) ? 'Mobile' : 'Desktop';
  return `${browser} · ${os} · ${device}`;
}

type LogRow = Prisma.AuditLogGetPayload<{ include: { user: { select: { name: true; email: true } } } }>;

function toDownloadRow(row: LogRow) {
  const meta = (row.meta ?? {}) as Record<string, unknown>;
  return {
    id: row.id,
    createdAt: row.createdAt,
    userId: row.userId,
    actorName: row.actorName ?? row.user?.name ?? row.user?.email ?? null,
    actorRole: row.actorRole,
    // The name now, when it differs from the name at the time of the download.
    currentName: row.user?.name ?? null,
    // 36A rows have no meta.source: the action text identifies them.
    source: (meta.source as DownloadSource | undefined) ?? ACTION_INFO[row.action]?.source ?? null,
    format: (meta.format as DownloadFormat | undefined) ?? ACTION_INFO[row.action]?.format ?? null,
    recordId: row.recordId,
    orderNumber: (meta.orderNumber as string | undefined) ?? null,
    result: row.result,
    filters: (meta.filters as Record<string, string | number | null> | undefined) ?? null,
    dataScope: (meta.dataScope as string | undefined) ?? null,
    rowCount: (meta.rowCount as number | undefined) ?? null,
    totalAmount: (meta.totalAmount as number | undefined) ?? null,
    fileSizeBytes: (meta.fileSizeBytes as number | undefined) ?? null,
    durationMs: (meta.durationMs as number | undefined) ?? null,
    error: (meta.error as string | undefined) ?? null,
    ip: row.ip,
    forwardedFor: (meta.forwardedFor as string | undefined) ?? null,
    userAgent: row.userAgent,
    device: describeUserAgent(row.userAgent),
  };
}

export type DownloadRow = ReturnType<typeof toDownloadRow>;

const includeUser = { user: { select: { name: true, email: true } } } as const;

function buildWhere(q: Omit<DownloadHistoryQuery, 'page' | 'pageSize'>): Prisma.AuditLogWhereInput {
  const where: Prisma.AuditLogWhereInput = { module: DOWNLOAD_MODULE };
  if (q.from || q.to) where.createdAt = { ...(q.from && { gte: q.from }), ...(q.to && { lt: q.to }) };
  if (q.userId) where.userId = q.userId;
  if (q.source !== 'all' || q.format !== 'all') {
    // The (source, format) pair is encoded in the action text, so both filters
    // become one indexed-friendly "action IN (...)".
    const actions = Object.entries(DOWNLOAD_ACTIONS).flatMap(([source, byFormat]) =>
      Object.entries(byFormat)
        .filter(([format]) => (q.source === 'all' || q.source === source) && (q.format === 'all' || q.format === format))
        .map(([, action]) => action as string)
    );
    where.action = { in: actions };
  }
  if (q.result !== 'all') where.result = q.result;
  if (q.scope !== 'all') where.meta = { path: ['dataScope'], equals: q.scope };
  return where;
}

export const developerService = {
  async listDownloads(q: DownloadHistoryQuery) {
    const where = buildWhere(q);
    const [rows, total] = await Promise.all([
      prisma.auditLog.findMany({
        where,
        include: includeUser,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
      }),
      prisma.auditLog.count({ where }),
    ]);
    return { data: rows.map(toDownloadRow), total, page: q.page, pageSize: q.pageSize };
  },

  // Everyone who appears in the download history (including since-deleted
  // accounts), for the Employee filter.
  async downloadEmployees() {
    const groups = await prisma.auditLog.groupBy({
      by: ['userId'],
      where: { module: DOWNLOAD_MODULE, userId: { not: null } },
    });
    const ids = groups.map((g) => g.userId).filter((id): id is number => id !== null);
    if (ids.length === 0) return [];
    const users = await prisma.user.findMany({
      where: { id: { in: ids } },
      select: { id: true, name: true, email: true, role: true },
      orderBy: { name: 'asc' },
    });
    return users.map((u) => ({ id: u.id, name: u.name ?? u.email, role: u.role }));
  },

  async overview(now = new Date()) {
    const today = startOfTodayIst(now);
    const sevenDays = new Date(today.getTime() - 6 * 24 * 60 * 60 * 1000);
    const base = { module: DOWNLOAD_MODULE };
    const [todayCount, last7Days, problems7Days, recent] = await Promise.all([
      prisma.auditLog.count({ where: { ...base, result: 'SUCCESS', createdAt: { gte: today } } }),
      prisma.auditLog.count({ where: { ...base, result: 'SUCCESS', createdAt: { gte: sevenDays } } }),
      prisma.auditLog.count({ where: { ...base, result: { in: ['FAILED', 'DENIED'] }, createdAt: { gte: sevenDays } } }),
      prisma.auditLog.findMany({
        where: base,
        include: includeUser,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 10,
      }),
    ]);
    return {
      downloads: { today: todayCount, last7Days, failedOrDenied7Days: problems7Days },
      recent: recent.map(toDownloadRow),
    };
  },
};
