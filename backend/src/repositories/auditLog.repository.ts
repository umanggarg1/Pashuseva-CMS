import prisma from '../lib/prisma';
import { Prisma } from '../generated/prisma/client';

export const auditLogRepository = {
  // userId omitted/undefined means the system performed the action (the daily
  // Trash purge), not an Admin — shown as "System" rather than a person.
  // targetUserId (Phase 36E): the employee the row is about (Employee Trash actions).
  create(data: { userId?: number; action: string; meta?: Prisma.InputJsonValue; targetUserId?: number }) {
    return prisma.auditLog.create({
      data: { userId: data.userId, action: data.action, meta: data.meta, targetUserId: data.targetUserId },
    });
  },
};
