import prisma from '../lib/prisma';
import { Prisma } from '../generated/prisma/client';
import {
  ACTION_INFO,
  DOWNLOAD_ACTIONS,
  DOWNLOAD_MODULE,
  type DownloadFormat,
  type DownloadSource,
} from './downloadLog.service';
import {
  LEGACY_SECURITY_ACTIONS,
  SECURITY_ACTION_INFO,
  SECURITY_ACTIONS,
  SECURITY_MODULE,
  type LegacySecurityEvent,
  type SecurityEvent,
} from './securityLog.service';
import type { DownloadHistoryQuery, SecurityHistoryQuery } from '../schemas/developer.schema';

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

// ── Phase 36C: Security & Login history ─────────────────────────────────────

const LEGACY_ACTIONS = Object.values(LEGACY_SECURITY_ACTIONS).flat();
const SECURITY_BASE: Prisma.AuditLogWhereInput = {
  OR: [{ module: SECURITY_MODULE }, { module: null, action: { in: LEGACY_ACTIONS } }],
};
// Phase 36F: sign-outs belong with sign-ins (not with account changes).
const LOGIN_EVENTS: SecurityEvent[] = ['LOGIN', 'LOGOUT', 'SESSION_REVOKED'];
const PASSWORD_EVENTS: SecurityEvent[] = ['PASSWORD_CHANGED', 'PASSWORD_RESET', 'PASSWORD_RESET_REQUESTED'];

function actionsFor(event: SecurityHistoryQuery['event']): string[] | null {
  const all = Object.keys(SECURITY_ACTIONS) as SecurityEvent[];
  const one = (e: SecurityEvent | LegacySecurityEvent) =>
    e in LEGACY_SECURITY_ACTIONS ? LEGACY_SECURITY_ACTIONS[e as LegacySecurityEvent] : [SECURITY_ACTIONS[e as SecurityEvent]];
  switch (event) {
    case 'all':
      return null;
    case 'LOGINS':
      return LOGIN_EVENTS.flatMap(one);
    case 'PASSWORDS':
      return PASSWORD_EVENTS.flatMap(one);
    case 'ACCOUNTS':
      return [
        ...all.filter((e) => !LOGIN_EVENTS.includes(e) && !PASSWORD_EVENTS.includes(e)).flatMap(one),
        ...LEGACY_ACTIONS,
      ];
    default:
      return one(event);
  }
}

function buildSecurityWhere(q: Omit<SecurityHistoryQuery, 'page' | 'pageSize'>): Prisma.AuditLogWhereInput {
  const and: Prisma.AuditLogWhereInput[] = [SECURITY_BASE];
  if (q.from || q.to) and.push({ createdAt: { ...(q.from && { gte: q.from }), ...(q.to && { lt: q.to }) } });
  const actions = actionsFor(q.event);
  if (actions) and.push({ action: { in: actions } });
  if (q.userId) {
    // Anyone involved: who did it, whose account it was (rows before 36C keep
    // the account in meta.userId).
    and.push({
      OR: [
        { userId: q.userId },
        { targetUserId: q.userId },
        { module: null, meta: { path: ['userId'], equals: q.userId } },
      ],
    });
  }
  if (q.result === 'SUCCESS') {
    // Rows before 36C have no result column: they only record completed actions.
    and.push({ OR: [{ result: 'SUCCESS' }, { result: null, module: null }] });
  } else if (q.result !== 'all') {
    and.push({ result: q.result });
  }
  return { AND: and };
}

type TargetInfo = { name: string | null; email: string; role: string | null; deletedAt: Date | null };

function toSecurityRow(row: LogRow, targets: Map<number, TargetInfo>) {
  const meta = (row.meta ?? {}) as Record<string, unknown>;
  const legacy = row.module === null;
  const targetUserId = row.targetUserId ?? (legacy && typeof meta.userId === 'number' ? meta.userId : null);
  const target = targetUserId ? targets.get(targetUserId) : undefined;
  const legacyDetails: Record<string, unknown> = {};
  if (legacy) {
    if (meta.expiresAt) legacyDetails.trashUntil = meta.expiresAt;
    if (meta.reason) legacyDetails.why = meta.reason;
  }
  return {
    id: row.id,
    createdAt: row.createdAt,
    event: (meta.event as SecurityEvent | undefined) ?? SECURITY_ACTION_INFO[row.action] ?? null,
    action: row.action,
    result: row.result ?? (legacy ? 'SUCCESS' : null),
    // Rows before 36C use meta.reason for the purge reason (shown in details instead).
    reason: !legacy && typeof meta.reason === 'string' ? meta.reason : null,
    userId: row.userId,
    actorName: row.actorName ?? row.user?.name ?? row.user?.email ?? null,
    actorRole: row.actorRole,
    currentName: row.user?.name ?? null,
    targetUserId,
    targetName: target?.name ?? target?.email ?? (legacy ? ((meta.name as string | undefined) ?? null) : null),
    targetEmail: target?.email ?? null,
    targetRole: target?.role ?? null,
    targetDeleted: !!target?.deletedAt,
    email: (meta.email as string | undefined) ?? null,
    details: legacy
      ? Object.keys(legacyDetails).length > 0
        ? legacyDetails
        : null
      : ((meta.details as Record<string, unknown> | undefined) ?? null),
    error: (meta.error as string | undefined) ?? null,
    ip: row.ip,
    forwardedFor: (meta.forwardedFor as string | undefined) ?? null,
    userAgent: row.userAgent,
    device: describeUserAgent(row.userAgent),
    beforeHistory: legacy,
  };
}

export type SecurityRow = ReturnType<typeof toSecurityRow>;

async function toSecurityRows(rows: LogRow[]) {
  const ids = new Set<number>();
  for (const r of rows) {
    const meta = (r.meta ?? {}) as Record<string, unknown>;
    const id = r.targetUserId ?? (r.module === null && typeof meta.userId === 'number' ? meta.userId : null);
    if (id) ids.add(id);
  }
  const users =
    ids.size === 0
      ? []
      : await prisma.user.findMany({
          where: { id: { in: [...ids] } },
          select: { id: true, name: true, email: true, role: true, deletedAt: true },
        });
  const targets = new Map(users.map((u) => [u.id, u]));
  return rows.map((r) => toSecurityRow(r, targets));
}

export const developerService = {
  async listSecurity(q: SecurityHistoryQuery) {
    const where = buildSecurityWhere(q);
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
    return { data: await toSecurityRows(rows), total, page: q.page, pageSize: q.pageSize };
  },

  // Every account (including deleted ones), for the "Person" filter.
  async securityPeople() {
    const users = await prisma.user.findMany({
      select: { id: true, name: true, email: true, role: true, deletedAt: true },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
    });
    return users.map((u) => ({ id: u.id, name: u.name ?? u.email, role: u.role, deleted: !!u.deletedAt }));
  },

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
    const security = { module: SECURITY_MODULE };
    const login = { ...security, action: SECURITY_ACTIONS.LOGIN };
    const accountActions = actionsFor('ACCOUNTS') ?? [];
    const [todayCount, last7Days, problems7Days, recent, loginsToday, failedLogins7Days, accountChanges7Days] = await Promise.all([
      prisma.auditLog.count({ where: { ...base, result: 'SUCCESS', createdAt: { gte: today } } }),
      prisma.auditLog.count({ where: { ...base, result: 'SUCCESS', createdAt: { gte: sevenDays } } }),
      prisma.auditLog.count({ where: { ...base, result: { in: ['FAILED', 'DENIED'] }, createdAt: { gte: sevenDays } } }),
      prisma.auditLog.findMany({
        where: base,
        include: includeUser,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 10,
      }),
      prisma.auditLog.count({ where: { ...login, result: 'SUCCESS', createdAt: { gte: today } } }),
      prisma.auditLog.count({ where: { ...login, result: { in: ['FAILED', 'DENIED'] }, createdAt: { gte: sevenDays } } }),
      prisma.auditLog.count({
        where: { AND: [SECURITY_BASE, { action: { in: accountActions } }, { createdAt: { gte: sevenDays } }] },
      }),
    ]);
    return {
      downloads: { today: todayCount, last7Days, failedOrDenied7Days: problems7Days },
      security: { loginsToday, failedLogins7Days, accountChanges7Days },
      recent: recent.map(toDownloadRow),
    };
  },
};
