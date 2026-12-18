import { Request, Response } from 'express';
import { userService } from '../services/user.service';
import { permissionService } from '../services/permission.service';
import {
  createUserSchema,
  updateUserSchema,
  userListQuerySchema,
  updateStatusSchema,
  updateRoleSchema,
  approveUserSchema,
  deleteUserSchema,
  userIdParamSchema,
  userManagerParamSchema,
  addManagerSchema,
} from '../schemas/user.schema';
import { updatePermissionsSchema } from '../schemas/permission.schema';
import { HttpError } from '../utils/httpError';
import prisma from '../lib/prisma';
import { permissionRepository } from '../repositories/permission.repository';
import { accountSnapshot, changes, withSecurityLog } from '../services/securityLog.service';

function requireActingUser(req: Request) {
  if (!req.user) throw new HttpError(401, 'Not authenticated');
  return req.user;
}

// Phase 36C: every account / permission change below is recorded in the
// Developer security log (securityLog.service withSecurityLog): what changed,
// by whom, from where. A refusal for lack of authority is recorded as Denied.
async function managerName(id: number | undefined | null) {
  if (!id) return null;
  const m = await prisma.user.findUnique({ where: { id }, select: { name: true, email: true } });
  return m?.name ?? m?.email ?? null;
}

export const userController = {
  async list(req: Request, res: Response) {
    const query = userListQuerySchema.parse(req.query);
    const users = await userService.list(requireActingUser(req), query.search, query.status);
    res.json(users);
  },

  async create(req: Request, res: Response) {
    const input = createUserSchema.parse(req.body);
    const actingUser = requireActingUser(req);
    const user = await withSecurityLog(
      req,
      'ACCOUNT_CREATED',
      null,
      () => userService.create(input, actingUser),
      async (u) => ({
        name: u.name,
        email: u.email,
        role: u.role,
        ...(u.role === 'EMPLOYEE' && {
          managerId: input.managerId ?? actingUser.id,
          managerName: await managerName(input.managerId ?? actingUser.id),
        }),
      }),
      (u) => u.id
    );
    res.status(201).json(user);
  },

  async update(req: Request, res: Response) {
    const { id } = userIdParamSchema.parse(req.params);
    const input = updateUserSchema.parse(req.body);
    const before = await accountSnapshot(id);
    const user = await withSecurityLog(
      req,
      'ACCOUNT_EDITED',
      id,
      () => userService.update(id, input, requireActingUser(req)),
      (u) => changes(before, u, ['name', 'email'])
    );
    res.json(user);
  },

  async updateStatus(req: Request, res: Response) {
    const { id } = userIdParamSchema.parse(req.params);
    const { status } = updateStatusSchema.parse(req.body);
    const before = await accountSnapshot(id);
    const user = await withSecurityLog(
      req,
      'STATUS_CHANGED',
      id,
      () => userService.updateStatus(id, status, requireActingUser(req)),
      (u) => changes(before, u, ['status'])
    );
    res.json(user);
  },

  async updateRole(req: Request, res: Response) {
    const { id } = userIdParamSchema.parse(req.params);
    const { role } = updateRoleSchema.parse(req.body);
    const before = await accountSnapshot(id);
    const user = await withSecurityLog(
      req,
      'ROLE_CHANGED',
      id,
      () => userService.updateRole(id, role, requireActingUser(req)),
      (u) => changes(before, u, ['role'])
    );
    res.json(user);
  },

  async approve(req: Request, res: Response) {
    const { id } = userIdParamSchema.parse(req.params);
    const input = approveUserSchema.parse(req.body);
    const before = await accountSnapshot(id);
    const user = await withSecurityLog(
      req,
      'ACCOUNT_APPROVED',
      id,
      () => userService.approve(id, input, requireActingUser(req)),
      (u) => ({
        requestedRole: before?.requestedRole ?? null,
        role: u.role,
        permissions: [...input.permissions].sort(),
        customerDataScope: u.customerDataScope,
        orderDataScope: u.orderDataScope,
      })
    );
    res.json(user);
  },

  async reject(req: Request, res: Response) {
    const { id } = userIdParamSchema.parse(req.params);
    const before = await accountSnapshot(id);
    const user = await withSecurityLog(
      req,
      'ACCOUNT_REJECTED',
      id,
      () => userService.reject(id, requireActingUser(req)),
      (u) => ({ requestedRole: before?.requestedRole ?? null, ...changes(before, u, ['status']) })
    );
    res.json(user);
  },

  async suspend(req: Request, res: Response) {
    const { id } = userIdParamSchema.parse(req.params);
    const before = await accountSnapshot(id);
    const user = await withSecurityLog(
      req,
      'ACCOUNT_SUSPENDED',
      id,
      () => userService.suspend(id, requireActingUser(req)),
      (u) => changes(before, u, ['status'])
    );
    res.json(user);
  },

  async reactivate(req: Request, res: Response) {
    const { id } = userIdParamSchema.parse(req.params);
    const before = await accountSnapshot(id);
    const user = await withSecurityLog(
      req,
      'ACCOUNT_REACTIVATED',
      id,
      () => userService.reactivate(id, requireActingUser(req)),
      (u) => changes(before, u, ['status'])
    );
    res.json(user);
  },

  async getPermissions(req: Request, res: Response) {
    const { id } = userIdParamSchema.parse(req.params);
    const permissions = await permissionService.getForUser(id, requireActingUser(req));
    res.json({ permissions });
  },

  async updatePermissions(req: Request, res: Response) {
    const { id } = userIdParamSchema.parse(req.params);
    const input = updatePermissionsSchema.parse(req.body);
    const [beforePermissions, before] = await Promise.all([permissionRepository.getForUser(id), accountSnapshot(id)]);
    const updated = await withSecurityLog(
      req,
      'PERMISSIONS_CHANGED',
      id,
      () => permissionService.replaceForUser(id, input, requireActingUser(req)),
      async (perms) => {
        const after = await accountSnapshot(id);
        return {
          added: perms.filter((p) => !beforePermissions.includes(p)).sort(),
          removed: beforePermissions.filter((p) => !(perms as string[]).includes(p)).sort(),
          ...changes(before, after, ['customerDataScope', 'orderDataScope']),
        };
      }
    );
    res.json({ permissions: updated });
  },

  // Phase 18 item 3: add/remove an Employee from an additional Manager's team.
  async addManagerTeam(req: Request, res: Response) {
    const { id } = userIdParamSchema.parse(req.params);
    const { managerId } = addManagerSchema.parse(req.body);
    await withSecurityLog(
      req,
      'TEAM_ADDED',
      id,
      () => userService.addManagerTeam(id, managerId, requireActingUser(req)),
      async () => ({ managerId, managerName: await managerName(managerId) })
    );
    res.status(204).send();
  },

  async removeManagerTeam(req: Request, res: Response) {
    const { id, managerId } = userManagerParamSchema.parse(req.params);
    await withSecurityLog(
      req,
      'TEAM_REMOVED',
      id,
      () => userService.removeManagerTeam(id, managerId, requireActingUser(req)),
      async () => ({ managerId, managerName: await managerName(managerId) })
    );
    res.status(204).send();
  },

  async getDeleteImpact(req: Request, res: Response) {
    const { id } = userIdParamSchema.parse(req.params);
    const impact = await userService.getDeleteImpact(id, requireActingUser(req));
    res.json(impact);
  },

  async delete(req: Request, res: Response) {
    const { id } = userIdParamSchema.parse(req.params);
    const { reassignToUserId } = deleteUserSchema.parse(req.body);
    const user = await userService.delete(id, requireActingUser(req), reassignToUserId);
    res.json(user);
  },
};
