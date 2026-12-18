import { Request, Response } from 'express';
import { authService } from '../services/auth.service';
import {
  signupSchema,
  loginSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  changePasswordSchema,
} from '../schemas/auth.schema';
import { AUTH_COOKIE_NAME, authCookieOptions } from '../utils/jwt';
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
      session = await authService.login(email, password);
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
    const { token, user, permissions } = session;
    await recordSecurity({ req, event: 'LOGIN', result: 'SUCCESS', actorId: user.id, targetUserId: user.id, email });

    res.cookie(AUTH_COOKIE_NAME, token, authCookieOptions());
    res.json({ user: { ...user, permissions } });
  },

  async logout(_req: Request, res: Response) {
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
    let userId: number;
    try {
      userId = await authService.resetPassword(token, password);
    } catch (err) {
      if (err instanceof HttpError && err.status === 400) {
        await recordSecurity({ req, event: 'PASSWORD_RESET', result: 'FAILED', actorId: null, reason: 'INVALID_RESET_LINK' });
      }
      throw err;
    }
    await recordSecurity({ req, event: 'PASSWORD_RESET', result: 'SUCCESS', actorId: userId, targetUserId: userId });
    res.json({ message: 'Password reset successfully.' });
  },

  async changePassword(req: Request, res: Response) {
    if (!req.user) throw new HttpError(401, 'Not authenticated');
    const { currentPassword, newPassword } = changePasswordSchema.parse(req.body);
    const userId = req.user.id;
    try {
      await authService.changePassword(userId, currentPassword, newPassword);
    } catch (err) {
      if (err instanceof HttpError && err.status === 400) {
        await recordSecurity({ req, event: 'PASSWORD_CHANGED', result: 'FAILED', targetUserId: userId, reason: 'WRONG_CURRENT_PASSWORD' });
      }
      throw err;
    }
    await recordSecurity({ req, event: 'PASSWORD_CHANGED', result: 'SUCCESS', targetUserId: userId });
    res.json({ message: 'Password changed successfully.' });
  },
};
