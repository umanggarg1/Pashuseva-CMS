import { Request, Response } from 'express';
import { authService } from '../services/auth.service';
import {
  signupSchema,
  loginSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  changePasswordSchema,
} from '../schemas/auth.schema';
import { AUTH_COOKIE_NAME, authCookieOptions, verifyAuthToken } from '../utils/jwt';
import { legacySessionId, sessionRepository } from '../repositories/session.repository';
import { clientIp, clip } from '../services/downloadLog.service';
import { logger } from '../logger';
import { HttpError } from '../utils/httpError';
import { LoginRejected, recordSecurity } from '../services/securityLog.service';

export const authController = {
  async signup(req: Request, res: Response) {
    const input = signupSchema.parse(req.body);
    await authService.signup(input);
    // Same response whether or not the email was already registered — see
    // authService.signup's comment. Mirrors forgotPassword's own wording.
    res.status(201).json({
      message:
        'If that email is not already registered, your account has been created and is waiting for approval from an administrator.',
    });
  },

  async login(req: Request, res: Response) {
    const { email, password } = loginSchema.parse(req.body);
    let session: Awaited<ReturnType<typeof authService.login>>;
    try {
      session = await authService.login(email, password, { ip: clientIp(req).ip, userAgent: clip(req.headers['user-agent']) });
    } catch (err) {
      // Phase 36C: record the attempt (email typed, reason, never the password).
      if (err instanceof LoginRejected) {
        await recordSecurity({
          req,
          event: 'LOGIN',
          result: err.status === 403 ? 'DENIED' : 'FAILED',
          actorId: null,
          targetUserId: err.accountId,
          reason: err.reason,
          email,
        });
      }
      throw err;
    }
    const { token, expiresAt, user, permissions } = session;
    await recordSecurity({ req, event: 'LOGIN', result: 'SUCCESS', actorId: user.id, targetUserId: user.id, email });

    res.cookie(AUTH_COOKIE_NAME, token, authCookieOptions(expiresAt));
    res.json({ user: { ...user, permissions } });
  },

  // The route stays open (no authenticate): a broken or expired cookie is simply
  // cleared, as before. Phase 36F: a valid one also ends its Session row and is
  // recorded as "Signed out" in Security & Login (owner decision 4).
  async logout(req: Request, res: Response) {
    const token = req.cookies?.[AUTH_COOKIE_NAME];
    if (token) {
      let payload: ReturnType<typeof verifyAuthToken> | null;
      try {
        payload = verifyAuthToken(token);
      } catch {
        payload = null;
      }
      if (payload) {
        try {
          const id = payload.sid ?? legacySessionId(token);
          const row = await sessionRepository.findById(id);
          let signedOut = false;
          if (row && row.userId === payload.sub) {
            signedOut = (await sessionRepository.end(id, 'LOGOUT', payload.sub)) > 0;
          } else if (!row && !payload.sid) {
            // Signed in before 36F and never used since: nothing to end, still a sign-out.
            signedOut = true;
          }
          if (signedOut) {
            await recordSecurity({ req, event: 'LOGOUT', result: 'SUCCESS', actorId: payload.sub, targetUserId: payload.sub });
          }
        } catch (err) {
          logger.warn('[session] could not end the session on sign-out; the cookie is still cleared', err);
        }
      }
    }
    res.clearCookie(AUTH_COOKIE_NAME, { ...authCookieOptions(), maxAge: undefined });
    res.status(204).send();
  },

  async me(req: Request, res: Response) {
    if (!req.user) throw new HttpError(401, 'Not authenticated');
    const user = await authService.me(req.user.id, req.user.permissions);
    res.json(user);
  },

  async forgotPassword(req: Request, res: Response) {
    const { email } = forgotPasswordSchema.parse(req.body);
    const accountId = await authService.forgotPassword(email);
    await recordSecurity({
      req,
      event: 'PASSWORD_RESET_REQUESTED',
      result: accountId ? 'SUCCESS' : 'FAILED',
      actorId: null,
      targetUserId: accountId,
      ...(!accountId && { reason: 'UNKNOWN_EMAIL' as const }),
      email,
    });
    res.json({ message: 'If that email is registered, a reset link has been sent.' });
  },

  async resetPassword(req: Request, res: Response) {
    const { token, password } = resetPasswordSchema.parse(req.body);
    let result: { userId: number; devicesSignedOut: number };
    try {
      result = await authService.resetPassword(token, password);
    } catch (err) {
      if (err instanceof HttpError && err.status === 400) {
        await recordSecurity({ req, event: 'PASSWORD_RESET', result: 'FAILED', actorId: null, reason: 'INVALID_RESET_LINK' });
      }
      throw err;
    }
    const { userId, devicesSignedOut } = result;
    await recordSecurity({
      req,
      event: 'PASSWORD_RESET',
      result: 'SUCCESS',
      actorId: userId,
      targetUserId: userId,
      details: { devicesSignedOut },
    });
    res.json({ message: 'Password reset successfully.' });
  },

  async changePassword(req: Request, res: Response) {
    if (!req.user) throw new HttpError(401, 'Not authenticated');
    const { currentPassword, newPassword } = changePasswordSchema.parse(req.body);
    const userId = req.user.id;
    let devicesSignedOut: number;
    try {
      devicesSignedOut = await authService.changePassword(userId, currentPassword, newPassword, req.user.sessionId);
    } catch (err) {
      if (err instanceof HttpError && err.status === 400) {
        await recordSecurity({ req, event: 'PASSWORD_CHANGED', result: 'FAILED', targetUserId: userId, reason: 'WRONG_CURRENT_PASSWORD' });
      }
      throw err;
    }
    await recordSecurity({ req, event: 'PASSWORD_CHANGED', result: 'SUCCESS', targetUserId: userId, details: { devicesSignedOut } });
    res.json({ message: 'Password changed successfully.' });
  },
};
