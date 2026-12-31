import crypto from 'node:crypto';
import prisma from '../lib/prisma';
import config from '../config';

// Phase 36F (PHASE36_TODO.md sections 15 + 18): sign-in sessions, one row per
// signed-in browser. This file is the ONE place that ends sessions: sign-out,
// Admin sign-out, password change / reset, and blocked accounts all come here.

export type SessionEndReason = 'LOGOUT' | 'ADMIN' | 'PASSWORD_CHANGED' | 'ACCOUNT_BLOCKED';

// A new sign-in's id: random, also put inside the sign-in token.
export function newSessionId() {
  return crypto.randomUUID();
}

// A sign-in from before 36F has no id in its token. Its row id is computed from the
// token itself (a keyed hash: the token cannot be read back from it), so the
// parallel requests of one page load all find or create the SAME row, and a row
// that was signed out stays signed out if the original cookie is used again.
export function legacySessionId(token: string) {
  return `legacy-${crypto.createHmac('sha256', config.jwtSecret).update(token).digest('hex').slice(0, 40)}`;
}

const notEnded = (now: Date) => ({ revokedAt: null, expiresAt: { gt: now } });

export const sessionRepository = {
  create(data: { id: string; userId: number; expiresAt: Date; ip: string | null; userAgent: string | null }) {
    return prisma.session.create({ data: { ...data, lastIp: data.ip } });
  },

  findById(id: string) {
    return prisma.session.findUnique({ where: { id } });
  },

  // Safe when several requests arrive at once: INSERT … ON CONFLICT DO NOTHING,
  // then read the one row.
  async findOrCreateLegacy(data: {
    id: string;
    userId: number;
    createdAt: Date;
    expiresAt: Date;
    ip: string | null;
    userAgent: string | null;
  }) {
    const now = new Date();
    await prisma.session.createMany({
      data: [{ ...data, lastSeenAt: now, lastIp: data.ip, legacy: true }],
      skipDuplicates: true,
    });
    return prisma.session.findUnique({ where: { id: data.id } });
  },

  // Last seen. The caller only calls this when the stored time is over a minute old.
  touch(id: string, ip: string | null, now = new Date()) {
    return prisma.session.updateMany({
      where: { id, revokedAt: null },
      data: { lastSeenAt: now, ...(ip && { lastIp: ip }) },
    });
  },

  /** Ends one session. Returns 1 if it was still open, else 0. */
  async end(id: string, reason: SessionEndReason, byUserId: number | null) {
    const r = await prisma.session.updateMany({
      where: { id, revokedAt: null },
      data: { revokedAt: new Date(), revokedById: byUserId, revokeReason: reason },
    });
    return r.count;
  },

  // The two writes for "sign out all of this person's devices", for use inside a
  // transaction (password change: together with the new password). Also sets
  // User.devicesSignedOutAt, so a pre-36F token that has no row yet is refused too.
  // keepSessionId: the device that stays signed in (your own password change).
  endAllForUserOps(
    userId: number,
    reason: SessionEndReason,
    byUserId: number | null,
    keepSessionId?: string,
    now = new Date()
  ) {
    return [
      prisma.session.updateMany({
        // Expired rows are already over: not counted, left as they are.
        where: { userId, revokedAt: null, expiresAt: { gt: now }, ...(keepSessionId && { id: { not: keepSessionId } }) },
        data: { revokedAt: now, revokedById: byUserId, revokeReason: reason },
      }),
      prisma.user.update({ where: { id: userId }, data: { devicesSignedOutAt: now } }),
    ] as const;
  },

  /** Ends all of a person's sessions (except keepSessionId). Returns how many were open. */
  async endAllForUser(userId: number, reason: SessionEndReason, byUserId: number | null, keepSessionId?: string) {
    const [ended] = await prisma.$transaction([...this.endAllForUserOps(userId, reason, byUserId, keepSessionId)]);
    return ended.count;
  },

  // Daily clean-up: rows that ended or expired more than `days` days ago.
  async deleteEndedBefore(cutoff: Date) {
    const r = await prisma.session.deleteMany({
      where: { OR: [{ revokedAt: { lt: cutoff } }, { expiresAt: { lt: cutoff } }] },
    });
    return r.count;
  },

  notEnded,
};
