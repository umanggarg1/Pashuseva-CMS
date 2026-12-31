import prisma from '../lib/prisma';
import { logger } from '../logger';
import { auditLogRepository } from '../repositories/auditLog.repository';
import { sessionRepository } from '../repositories/session.repository';

// Phase 36E: log clean-up (PHASE36_TODO.md section 16, owner decision 3).
// Deletes ONLY AuditLog download and security rows older than 2 years. Never the older
// AuditLog rows (Trash / WhatsApp actions), never OrderActivity / CustomerActivity /
// ProductActivity (business history), never WhatsApp tables, nothing else.
// Phase 36F: the same daily run also deletes sign-in Session rows that ended or
// expired more than 30 days ago (PHASE36_TODO.md section 15, decision 5).

export const RETENTION_MODULES = ['DOWNLOAD', 'SECURITY'] as const;
export const RETENTION_YEARS = 2;
export const LOG_CLEANUP_ACTION = 'Log clean-up';
export const SESSION_RETENTION_DAYS = 30;

const DAY_MS = 24 * 60 * 60 * 1000;

/** Rows older than this are past the limit: now minus 2 calendar years. */
export function retentionCutoff(now: Date = new Date()): Date {
  const cutoff = new Date(now);
  cutoff.setFullYear(cutoff.getFullYear() - RETENTION_YEARS);
  return cutoff;
}

/** Read-only: how many rows the next clean-up would delete (Database & Storage tab). */
export function countPastRetention(now: Date = new Date()) {
  return prisma.auditLog.count({
    where: { module: { in: [...RETENTION_MODULES] }, createdAt: { lt: retentionCutoff(now) } },
  });
}

export function sessionCutoff(now: Date = new Date()): Date {
  return new Date(now.getTime() - SESSION_RETENTION_DAYS * DAY_MS);
}

export async function runLogRetention(now: Date = new Date()) {
  const cutoff = retentionCutoff(now);
  // Sign-in sessions: not log rows and not recorded in the clean-up row (they are
  // only "who is signed in"; their sign-in / sign-out events stay in Security).
  const sessions = await sessionRepository.deleteEndedBefore(sessionCutoff(now));
  if (sessions > 0) logger.info(`Session clean-up: deleted ${sessions} sign-in session row(s) ended over ${SESSION_RETENTION_DAYS} days ago.`);
  const [downloads, security] = await Promise.all(
    RETENTION_MODULES.map(
      async (module) => (await prisma.auditLog.deleteMany({ where: { module, createdAt: { lt: cutoff } } })).count
    )
  );
  const deleted = downloads + security;
  if (deleted > 0) {
    // One row per run that deleted something. module stays null (not DOWNLOAD /
    // SECURITY), so a later clean-up never deletes its own record.
    await auditLogRepository.create({
      action: LOG_CLEANUP_ACTION,
      meta: { deleted, downloads, security, olderThan: cutoff.toISOString(), rule: `${RETENTION_YEARS} years` },
    });
    logger.info(`Log clean-up: deleted ${deleted} row(s) older than ${cutoff.toISOString()} (${downloads} downloads, ${security} security).`);
  }
  return { deleted, downloads, security, cutoff, sessions };
}

// Runs once a day, from the existing hourly Trash purge job (trash.service.ts). The
// first check runs at server start. Kept in memory only: a restart simply checks again.
let lastCheckedAt: Date | null = null;

export function lastLogRetentionCheck() {
  return lastCheckedAt;
}

export async function runLogRetentionIfDue(now: Date = new Date()) {
  if (lastCheckedAt && now.getTime() - lastCheckedAt.getTime() < DAY_MS) return null;
  lastCheckedAt = now;
  return runLogRetention(now);
}
