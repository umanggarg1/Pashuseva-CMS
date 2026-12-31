import bcrypt from 'bcrypt';
import crypto from 'node:crypto';
import { userRepository } from '../repositories/user.repository';
import { permissionRepository } from '../repositories/permission.repository';
import { passwordResetRepository } from '../repositories/passwordReset.repository';
import { signAuthToken, SESSION_TTL_MS } from '../utils/jwt';
import { newSessionId, sessionRepository } from '../repositories/session.repository';
import { HttpError } from '../utils/httpError';
import { logger } from '../logger';
import type { SignupInput } from '../schemas/auth.schema';
import { LoginRejected } from './securityLog.service';

const SALT_ROUNDS = 12;
const RESET_TOKEN_TTL_MS = 60 * 60 * 1000; // 1 hour

function hashToken(token: string) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function sanitizeUser(user: {
  id: number;
  name: string | null;
  email: string;
  phone: string | null;
  role: string | null;
  status: string;
}) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    phone: user.phone,
    role: user.role,
    status: user.status,
  };
}

export const authService = {
  async signup(input: SignupInput) {
    const existing = await userRepository.findByEmail(input.email);
    // Same rule as forgotPassword: never reveal whether an email is already
    // registered. A 409 "already exists" here would let anyone probe arbitrary
    // addresses against this CRM's user list. If it's taken, silently do nothing —
    // the controller returns the identical response either way.
    if (existing) return;

    const passwordHash = await this.hashPassword(input.password);
    await userRepository.signup({
      name: input.name,
      email: input.email,
      phone: input.phone,
      passwordHash,
      requestedRole: input.requestedRole,
    });
  },

  // Phase 36F: `client` is the browser's IP and User-Agent, stored on its Session row.
  async login(email: string, password: string, client: { ip: string | null; userAgent: string | null }) {
    // Phase 36C: LoginRejected is an HttpError with the same status and message as
    // before; its reason only goes to the Developer security log.
    const user = await userRepository.findByEmail(email);
    if (!user) throw new LoginRejected(401, 'Invalid email or password', 'UNKNOWN_EMAIL');

    const validPassword = await bcrypt.compare(password, user.passwordHash);
    if (!validPassword) throw new LoginRejected(401, 'Invalid email or password', 'WRONG_PASSWORD', user.id);

    // A trashed account (Phase 3 addendum) must never log in, regardless of
    // `status` — deletion is orthogonal to status by design (an ACTIVE employee can
    // be trashed without their status changing), so this needs its own explicit
    // check; `status` alone doesn't catch it. findByEmail deliberately doesn't
    // filter deletedAt (signup/login both need to see the email is still taken), so
    // the check has to happen here instead.
    if (user.deletedAt) {
      throw new LoginRejected(403, 'This account is not active. Contact an administrator.', 'ACCOUNT_DELETED', user.id);
    }

    // A PENDING account can log in — it just sees a "waiting for approval" screen
    // instead of the app, per Phase 15. Every other non-ACTIVE status (SUSPENDED,
    // INACTIVE, REJECTED) is still fully blocked here, same as before.
    if (user.status !== 'ACTIVE' && user.status !== 'PENDING') {
      throw new LoginRejected(
        403,
        'This account is not active. Contact an administrator.',
        user.status === 'SUSPENDED' ? 'ACCOUNT_SUSPENDED' : user.status === 'REJECTED' ? 'ACCOUNT_REJECTED' : 'ACCOUNT_INACTIVE',
        user.id
      );
    }

    await userRepository.updateLastLogin(user.id);
    const permissions = await permissionRepository.getForUser(user.id);

    // Phase 36F: one Session row per sign-in; its id goes inside the token. Same
    // 7-day length as before.
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
    const session = await sessionRepository.create({ id: newSessionId(), userId: user.id, expiresAt, ...client });
    const token = signAuthToken({ sub: user.id, role: user.role, sid: session.id }, expiresAt);
    return { token, expiresAt, user: sanitizeUser(user), permissions };
  },

  // Phase 20 Step 3: permissions are passed in rather than re-fetched — the
  // authenticate middleware already looked them up for this exact request to
  // populate req.user, so querying them again here was pure duplicate work on
  // every single call to this endpoint. Only the display fields req.user doesn't
  // carry (name/email/phone/status) need an actual query.
  async me(userId: number, permissions: string[]) {
    const user = await userRepository.findById(userId);
    if (!user) throw new HttpError(401, 'Not authenticated');
    return { ...sanitizeUser(user), permissions };
  },

  // Returns the account id (or null) for the security log only; the response is
  // the same either way.
  async forgotPassword(email: string): Promise<number | null> {
    const user = await userRepository.findByEmail(email);
    // Always behave the same way whether or not the account exists, to avoid leaking
    // which emails are registered.
    if (!user) return null;

    const rawToken = crypto.randomBytes(32).toString('hex');
    await passwordResetRepository.create({
      userId: user.id,
      tokenHash: hashToken(rawToken),
      expiresAt: new Date(Date.now() + RESET_TOKEN_TTL_MS),
    });

    // No email delivery yet — log the reset link for local development instead of
    // sending anything, and never return the raw token via the API response.
    logger.info(`Password reset requested for ${email}. Dev-only token: ${rawToken}`);
    return user.id;
  },

  // Returns whose password was reset and how many devices were signed out (for the
  // security log). Phase 36F: a reset signs out ALL devices.
  async resetPassword(rawToken: string, newPassword: string): Promise<{ userId: number; devicesSignedOut: number }> {
    const tokenHash = hashToken(rawToken);
    const resetToken = await passwordResetRepository.findValidByTokenHash(tokenHash);
    if (!resetToken) throw new HttpError(400, 'Invalid or expired reset token');

    const passwordHash = await bcrypt.hash(newPassword, SALT_ROUNDS);
    const devicesSignedOut = await userRepository.updatePasswordHash(resetToken.userId, passwordHash);
    await passwordResetRepository.markUsed(resetToken.id);
    return { userId: resetToken.userId, devicesSignedOut };
  },

  // Phase 36F: the device you are on (currentSessionId) stays signed in; every other
  // device is signed out. Returns how many were signed out.
  async changePassword(userId: number, currentPassword: string, newPassword: string, currentSessionId?: string) {
    const user = await userRepository.findById(userId);
    if (!user) throw new HttpError(401, 'Not authenticated');

    const validPassword = await bcrypt.compare(currentPassword, user.passwordHash);
    if (!validPassword) throw new HttpError(400, 'Current password is incorrect');

    const passwordHash = await bcrypt.hash(newPassword, SALT_ROUNDS);
    return userRepository.updatePasswordHash(userId, passwordHash, { keepSessionId: currentSessionId, byUserId: userId });
  },

  hashPassword(password: string) {
    return bcrypt.hash(password, SALT_ROUNDS);
  },
};
