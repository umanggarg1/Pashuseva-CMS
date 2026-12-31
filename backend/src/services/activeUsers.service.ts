import type { Request } from 'express';
import prisma from '../lib/prisma';
import { Prisma } from '../generated/prisma/client';
import { HttpError, NotFoundError } from '../utils/httpError';
import { sessionRepository } from '../repositories/session.repository';
import { userRepository } from '../repositories/user.repository';
import { recordSecurity } from './securityLog.service';
import { describeUserAgent } from './developer.service';
import type { SessionsQuery } from '../schemas/developer.schema';

// Phase 36F (PHASE36_TODO.md sections 15 + 18): Developer → Active Users (Admin only).
// Status comes only from real requests (no heartbeat):
//   Active: last request within 5 minutes; Idle: 5–30 minutes; Offline: over 30
//   minutes, still signed in; Ended: signed out or expired.

export const ACTIVE_MS = 5 * 60 * 1000;
export const IDLE_MS = 30 * 60 * 1000;

export type SessionStatus = 'ACTIVE' | 'IDLE' | 'OFFLINE' | 'ENDED';

export function sessionStatus(
  s: { revokedAt: Date | null; expiresAt: Date; lastSeenAt: Date },
  now = new Date()
): SessionStatus {
  if (s.revokedAt || s.expiresAt <= now) return 'ENDED';
  const age = now.getTime() - s.lastSeenAt.getTime();
  if (age <= ACTIVE_MS) return 'ACTIVE';
  if (age <= IDLE_MS) return 'IDLE';
  return 'OFFLINE';
}

function statusWhere(status: SessionsQuery['status'], now: Date): Prisma.SessionWhereInput {
  const open = { revokedAt: null, expiresAt: { gt: now } };
  const activeFrom = new Date(now.getTime() - ACTIVE_MS);
  const idleFrom = new Date(now.getTime() - IDLE_MS);
  switch (status) {
    case 'ALL':
      return {};
    case 'ENDED':
      return { OR: [{ revokedAt: { not: null } }, { expiresAt: { lte: now } }] };
    case 'ACTIVE':
      return { ...open, lastSeenAt: { gte: activeFrom } };
    case 'IDLE':
      return { ...open, lastSeenAt: { lt: activeFrom, gte: idleFrom } };
    case 'OFFLINE':
      return { ...open, lastSeenAt: { lt: idleFrom } };
    default:
      return open;
  }
}

const include = {
  user: { select: { name: true, email: true, role: true, deletedAt: true } },
  revokedBy: { select: { name: true, email: true } },
} as const;
type SessionWithUser = Prisma.SessionGetPayload<{ include: typeof include }>;

function toRow(s: SessionWithUser, currentSessionId: string | undefined, now: Date) {
  return {
    // The id is only used to sign out this row; it is never written to a log.
    id: s.id,
    userId: s.userId,
    name: s.user.name ?? s.user.email,
    email: s.user.email,
    role: s.user.role,
    userDeleted: !!s.user.deletedAt,
    signedInAt: s.createdAt,
    lastSeenAt: s.lastSeenAt,
    expiresAt: s.expiresAt,
    ip: s.ip,
    lastIp: s.lastIp && s.lastIp !== s.ip ? s.lastIp : null,
    userAgent: s.userAgent,
    device: describeUserAgent(s.userAgent),
    // Signed in before Phase 36F: the sign-in time is from the old token.
    beforeTracking: s.legacy,
    status: sessionStatus(s, now),
    endedAt: s.revokedAt ?? (s.expiresAt <= now ? s.expiresAt : null),
    endReason: s.revokedAt ? s.revokeReason : s.expiresAt <= now ? 'EXPIRED' : null,
    endedByName: s.revokedBy ? (s.revokedBy.name ?? s.revokedBy.email) : null,
    current: s.id === currentSessionId,
  };
}
export type ActiveUserRow = ReturnType<typeof toRow>;

export const activeUsersService = {
  async list(q: SessionsQuery, currentSessionId: string | undefined, now = new Date()) {
    const where: Prisma.SessionWhereInput = {
      AND: [statusWhere(q.status, now), ...(q.userId ? [{ userId: q.userId }] : [])],
    };
    const [total, rows] = await Promise.all([
      prisma.session.count({ where }),
      prisma.session.findMany({
        where,
        include,
        orderBy: [{ lastSeenAt: 'desc' }, { createdAt: 'desc' }],
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
      }),
    ]);
    return { data: rows.map((r) => toRow(r, currentSessionId, now)), total, page: q.page, pageSize: q.pageSize };
  },

  // People with a sign-in (for the employee filter), newest activity first not needed: by name.
  async people() {
    const users = await prisma.user.findMany({
      where: { sessions: { some: {} } },
      select: { id: true, name: true, email: true, role: true },
      orderBy: { name: 'asc' },
    });
    return users.map((u) => ({ id: u.id, name: u.name ?? u.email, role: u.role }));
  },

  /** People who used the CRM in the last 5 minutes (Overview card). */
  async activeNowCount(now = new Date()) {
    const rows = await prisma.session.findMany({
      where: statusWhere('ACTIVE', now),
      distinct: ['userId'],
      select: { userId: true },
    });
    return rows.length;
  },

  // "Sign out this device".
  async revokeOne(req: Request, sessionId: string) {
    const admin = req.user!;
    if (sessionId === admin.sessionId) {
      throw new HttpError(400, 'This is the device you are using. Use Sign out instead.');
    }
    const s = await sessionRepository.findById(sessionId);
    if (!s) throw new NotFoundError('Sign-in not found');
    const now = new Date();
    if (s.revokedAt || s.expiresAt <= now) throw new HttpError(400, 'This device is already signed out');
    const ended = await sessionRepository.end(sessionId, 'ADMIN', admin.id);
    if (ended === 0) throw new HttpError(400, 'This device is already signed out');
    await recordSecurity({
      req,
      event: 'SESSION_REVOKED',
      result: 'SUCCESS',
      targetUserId: s.userId,
      // Never the token, cookie or session id.
      details: {
        scope: 'ONE_DEVICE',
        device: describeUserAgent(s.userAgent) ?? 'Unknown device',
        deviceIp: s.ip ?? 'Unknown',
      },
    });
    return { devicesSignedOut: 1 };
  },

  // "Sign out all devices" for one person. On your own account, the device you
  // are using stays signed in.
  async revokeAll(req: Request, userId: number) {
    const admin = req.user!;
    const target = await userRepository.findById(userId);
    if (!target) throw new NotFoundError('User not found');
    const keep = userId === admin.id ? admin.sessionId : undefined;
    const devicesSignedOut = await sessionRepository.endAllForUser(userId, 'ADMIN', admin.id, keep);
    await recordSecurity({
      req,
      event: 'SESSION_REVOKED',
      result: 'SUCCESS',
      targetUserId: userId,
      details: { scope: keep ? 'ALL_OTHER_DEVICES' : 'ALL_DEVICES', devicesSignedOut },
    });
    return { devicesSignedOut };
  },
};
