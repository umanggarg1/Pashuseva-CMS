import type { Request } from 'express';
import prisma from '../lib/prisma';
import { Prisma } from '../generated/prisma/client';
import { HttpError } from '../utils/httpError';
import logger from '../logger';
import { clientIp, clip } from './downloadLog.service';

// Phase 36C (PHASE36_TODO.md section 8): Login & Security History. One AuditLog
// row (module 'SECURITY') per sign-in attempt, password event and account /
// permission change. Rules:
// - never store a password, a reset token or a hash, only the event and its outcome;
// - writing the row never blocks or breaks the action (same rule as downloads):
//   any failure here is only a server-log warning.

export const SECURITY_MODULE = 'SECURITY';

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
  | 'TEAM_REMOVED';

export type SecurityResult = 'SUCCESS' | 'FAILED' | 'DENIED';

// The stored `action` text per event (the result column says whether it worked).
export const SECURITY_ACTIONS: Record<SecurityEvent, string> = {
  LOGIN: 'Login',
  // Phase 36F
  LOGOUT: 'Signed out',
  SESSION_REVOKED: 'Signed out by Admin',
  PASSWORD_CHANGED: 'Password changed',
  PASSWORD_RESET: 'Password reset',
  PASSWORD_RESET_REQUESTED: 'Password reset requested',
  ACCOUNT_CREATED: 'Account created',
  ACCOUNT_EDITED: 'Account details edited',
  ACCOUNT_APPROVED: 'Account approved',
  ACCOUNT_REJECTED: 'Account rejected',
  ACCOUNT_SUSPENDED: 'Account suspended',
  ACCOUNT_REACTIVATED: 'Account reactivated',
  STATUS_CHANGED: 'Account activated / deactivated',
  ROLE_CHANGED: 'Role changed',
  PERMISSIONS_CHANGED: 'Permissions changed',
  TEAM_ADDED: 'Added to a Manager’s team',
  TEAM_REMOVED: 'Removed from a Manager’s team',
};

// Account deletion rows written before 36C (user.service delete / restore /
// permanentlyDelete, no module column, target in meta.userId). Shown in the
// same history; their writes are unchanged.
export type LegacySecurityEvent = 'ACCOUNT_DELETED' | 'ACCOUNT_RESTORED' | 'ACCOUNT_PURGED';
export const LEGACY_SECURITY_ACTIONS: Record<LegacySecurityEvent, string[]> = {
  ACCOUNT_DELETED: ['Deleted Employee', 'Deleted Manager'],
  ACCOUNT_RESTORED: ['Restored Employee', 'Restored Manager'],
  ACCOUNT_PURGED: ['Permanently Deleted Employee', 'Permanently Deleted Manager'],
};

export const SECURITY_ACTION_INFO: Record<string, SecurityEvent | LegacySecurityEvent> = {
  ...Object.fromEntries(Object.entries(SECURITY_ACTIONS).map(([event, action]) => [action, event])),
  ...Object.fromEntries(
    Object.entries(LEGACY_SECURITY_ACTIONS).flatMap(([event, actions]) => actions.map((a) => [a, event]))
  ),
} as Record<string, SecurityEvent | LegacySecurityEvent>;

// Why a sign-in or password attempt did not work.
export type SecurityReason =
  | 'UNKNOWN_EMAIL'
  | 'WRONG_PASSWORD'
  | 'ACCOUNT_DELETED'
  | 'ACCOUNT_INACTIVE'
  | 'ACCOUNT_SUSPENDED'
  | 'ACCOUNT_REJECTED'
  | 'WRONG_CURRENT_PASSWORD'
  | 'INVALID_RESET_LINK'
  | 'NO_PERMISSION';

// Thrown by authService.login. Same status and message as before (the response
// never says whether the email exists); the reason is only for the log.
export class LoginRejected extends HttpError {
  constructor(
    status: number,
    message: string,
    readonly reason: SecurityReason,
    readonly accountId: number | null = null
  ) {
    super(status, message);
  }
}

export interface SecurityLogInput {
  req: Request;
  event: SecurityEvent;
  result: SecurityResult;
  // Who did it. Defaults to the signed-in user; null for a sign-in attempt that
  // did not work or a reset link (nobody is signed in).
  actorId?: number | null;
  // The account it happened to.
  targetUserId?: number | null;
  reason?: SecurityReason;
  // The email typed on the sign-in / forgot-password form (never the password).
  email?: string;
  // What changed, e.g. { role: { from, to } }. Plain JSON.
  details?: Prisma.InputJsonObject;
  error?: string;
}

export async function recordSecurity(input: SecurityLogInput): Promise<void> {
  const { req } = input;
  try {
    const actorId = input.actorId === undefined ? (req.user?.id ?? null) : input.actorId;
    const actor = actorId
      ? await prisma.user.findUnique({ where: { id: actorId }, select: { name: true, email: true, role: true } })
      : null;
    const { ip, forwardedFor } = clientIp(req);
    const meta: Prisma.InputJsonValue = {
      event: input.event,
      ...(input.reason && { reason: input.reason }),
      ...(input.email && { email: clip(input.email.toLowerCase()) }),
      ...(input.details && { details: input.details }),
      ...(input.error && { error: input.error.slice(0, 300) }),
      ...(forwardedFor && { forwardedFor }),
    };
    await prisma.auditLog.create({
      data: {
        userId: actorId,
        action: SECURITY_ACTIONS[input.event],
        module: SECURITY_MODULE,
        result: input.result,
        targetUserId: input.targetUserId ?? null,
        recordId: input.targetUserId ? String(input.targetUserId) : null,
        meta,
        ip,
        userAgent: clip(req.headers['user-agent']),
        actorName: actor?.name ?? actor?.email ?? null,
        actorRole: actor?.role ?? null,
      },
    });
  } catch (err) {
    logger.warn('[security-log] could not record a security event; the action was not blocked', err);
  }
}

// The account fields a change is described with. Never the password hash.
export function accountSnapshot(id: number) {
  return prisma.user.findUnique({
    where: { id },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      requestedRole: true,
      status: true,
      customerDataScope: true,
      orderDataScope: true,
    },
  });
}
export type AccountSnapshot = Awaited<ReturnType<typeof accountSnapshot>>;

// { field: { from, to } } for the fields that differ.
export function changes<T extends Record<string, unknown>>(
  before: Partial<T> | null | undefined,
  after: Partial<T> | null | undefined,
  fields: (keyof T & string)[]
): Prisma.InputJsonObject {
  const out: Record<string, Prisma.InputJsonValue> = {};
  for (const f of fields) {
    const from = (before?.[f] ?? null) as Prisma.InputJsonValue | null;
    const to = (after?.[f] ?? null) as Prisma.InputJsonValue | null;
    if (from !== to) out[f] = { from, to } as Prisma.InputJsonObject;
  }
  return out;
}

// Runs an account change and records it: SUCCESS with what changed, or DENIED
// when the server refused it for lack of authority (403). Other refusals (400 /
// 404, e.g. "not pending") change nothing and are not security events.
export async function withSecurityLog<T>(
  req: Request,
  event: SecurityEvent,
  targetUserId: number | null,
  run: () => Promise<T>,
  describe: (result: T) => Promise<Prisma.InputJsonObject> | Prisma.InputJsonObject,
  targetOf?: (result: T) => number | null
): Promise<T> {
  let result: T;
  try {
    result = await run();
  } catch (err) {
    if (err instanceof HttpError && err.status === 403) {
      await recordSecurity({ req, event, result: 'DENIED', targetUserId, reason: 'NO_PERMISSION', error: err.message });
    }
    throw err;
  }
  let details: Prisma.InputJsonObject | undefined;
  try {
    details = await describe(result);
  } catch (err) {
    logger.warn('[security-log] could not describe a change', err);
  }
  await recordSecurity({
    req,
    event,
    result: 'SUCCESS',
    targetUserId: targetOf ? targetOf(result) : targetUserId,
    details,
  });
  return result;
}
