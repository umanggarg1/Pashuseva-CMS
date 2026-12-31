import { NextFunction, Request, Response } from 'express';
import { verifyAuthToken, signAuthToken, authCookieOptions, AUTH_COOKIE_NAME } from '../utils/jwt';
import { userRepository } from '../repositories/user.repository';
import { permissionRepository } from '../repositories/permission.repository';
import { legacySessionId, sessionRepository } from '../repositories/session.repository';
import { clientIp, clip } from '../services/downloadLog.service';
import { HttpError } from '../utils/httpError';
import { logger } from '../logger';

// Phase 36F: "last seen" is written at most once a minute per browser.
export const LAST_SEEN_INTERVAL_MS = 60 * 1000;

export async function authenticate(req: Request, res: Response, next: NextFunction) {
  const token = req.cookies?.[AUTH_COOKIE_NAME];
  if (!token) return next(new HttpError(401, 'Not authenticated'));

  let payload;
  try {
    payload = verifyAuthToken(token);
  } catch {
    return next(new HttpError(401, 'Not authenticated'));
  }

  // Phase 36F: a token from before 36F has no session id; its row id comes from
  // the token itself (see legacySessionId).
  const sessionId = payload.sid ?? legacySessionId(token);

  // Phase 20 Step 3: run in parallel rather than sequentially — the permissions
  // lookup only ever needed payload.sub, which is already known before the user
  // lookup even starts, so there was never a real reason to wait for one before
  // starting the other. This is the single most-run code path in the app (every
  // authenticated request), so this shaves real time off all of them, not just
  // /auth/me. Phase 36F adds the Session lookup to the same Promise.all, so the
  // wait does not grow.
  //
  // Deliberately not wrapped in try/catch: a thrown error here is a real DB/infra
  // failure (e.g. Neon waking from autosuspend), not an auth decision — letting it
  // reach errorHandler as a 500 keeps it distinguishable from a genuine invalid
  // session, instead of masking a transient hiccup as "not authenticated" and
  // logging a still-valid session out.
  const [user, permissions, found] = await Promise.all([
    userRepository.findById(payload.sub),
    permissionRepository.getForUser(payload.sub),
    sessionRepository.findById(sessionId),
  ]);
  // PENDING is allowed through so a not-yet-approved account can hit /auth/me,
  // /auth/logout, and password-change — every actual business route stays
  // protected regardless, since authorize()/requireRole() both reject a role-less
  // user (Phase 15). Every other non-ACTIVE status is rejected here as before.
  if (!user || (user.status !== 'ACTIVE' && user.status !== 'PENDING')) {
    return next(new HttpError(401, 'Not authenticated'));
  }

  const now = new Date();
  const { ip } = clientIp(req);
  let session = found;
  if (!session && !payload.sid) {
    // Signed in before 36F (owner decision 1: nobody signs in again). Refused if
    // all of this person's devices were signed out after this token was issued
    // (password change, account blocked, Admin "Sign out all devices").
    if (user.devicesSignedOutAt && payload.iat * 1000 < user.devicesSignedOutAt.getTime()) {
      return next(new HttpError(401, 'Not authenticated'));
    }
    session = await sessionRepository.findOrCreateLegacy({
      id: sessionId,
      userId: user.id,
      createdAt: new Date(payload.iat * 1000),
      expiresAt: new Date(payload.exp * 1000),
      ip,
      userAgent: clip(req.headers['user-agent']),
    });
  }
  if (!session || session.userId !== user.id || session.revokedAt || session.expiresAt <= now) {
    return next(new HttpError(401, 'Not authenticated'));
  }

  if (!payload.sid) {
    // Quietly give the browser a token with its session id and the SAME expiry.
    res.cookie(
      AUTH_COOKIE_NAME,
      signAuthToken({ sub: user.id, role: user.role, sid: session.id }, session.expiresAt),
      authCookieOptions(session.expiresAt)
    );
  }

  if (now.getTime() - session.lastSeenAt.getTime() > LAST_SEEN_INTERVAL_MS) {
    // Not awaited: the page never waits for it, and a failure is only logged.
    sessionRepository.touch(session.id, ip, now).catch((err) => {
      logger.warn('[session] could not update last seen; the request was not affected', err);
    });
  }

  req.user = {
    id: user.id,
    role: user.role,
    permissions,
    customerDataScope: user.customerDataScope,
    orderDataScope: user.orderDataScope,
    sessionId: session.id,
  };
  next();
}
