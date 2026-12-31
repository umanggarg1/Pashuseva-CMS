import { Request, Response } from 'express';
import { developerService } from '../services/developer.service';
import {
  activityQuerySchema,
  downloadHistoryQuerySchema,
  securityHistoryQuerySchema,
  sessionsQuerySchema,
} from '../schemas/developer.schema';
import { activeUsersService } from '../services/activeUsers.service';
import { z } from 'zod';
import { activityService } from '../services/activity.service';
import { ACTIVITY_EXPORT_LIMIT, activityCsv } from '../services/activityExport';
import { recordDownload } from '../services/downloadLog.service';
import prisma from '../lib/prisma';
import { systemInfoService } from '../services/systemInfo.service';

export const developerController = {
  // Phase 36F: Active Users.
  async sessions(req: Request, res: Response) {
    const query = sessionsQuerySchema.parse(req.query);
    res.json(await activeUsersService.list(query, req.user?.sessionId));
  },

  async sessionPeople(_req: Request, res: Response) {
    res.json({ data: await activeUsersService.people() });
  },

  async revokeSession(req: Request, res: Response) {
    const id = z.string().min(1).max(100).parse(req.params.id);
    res.json(await activeUsersService.revokeOne(req, id));
  },

  async revokeUserSessions(req: Request, res: Response) {
    const userId = z.coerce.number().int().positive().parse(req.params.id);
    res.json(await activeUsersService.revokeAll(req, userId));
  },

  // Phase 36E: read-only System Information and Database & Storage.
  async system(_req: Request, res: Response) {
    res.json(await systemInfoService.system());
  },

  async database(_req: Request, res: Response) {
    res.json(await systemInfoService.database());
  },

  async overview(_req: Request, res: Response) {
    const [overview, activeNow] = await Promise.all([developerService.overview(), activeUsersService.activeNowCount()]);
    // Phase 36F: the "Active now" card.
    res.json({ ...overview, sessions: { activeNow } });
  },

  async downloads(req: Request, res: Response) {
    const query = downloadHistoryQuerySchema.parse(req.query);
    res.json(await developerService.listDownloads(query));
  },

  async downloadEmployees(_req: Request, res: Response) {
    res.json({ data: await developerService.downloadEmployees() });
  },

  // Phase 36C
  async security(req: Request, res: Response) {
    const query = securityHistoryQuerySchema.parse(req.query);
    res.json(await developerService.listSecurity(query));
  },

  async securityPeople(_req: Request, res: Response) {
    res.json({ data: await developerService.securityPeople() });
  },

  // Phase 36D: Employee Activity (read-only).
  async activity(req: Request, res: Response) {
    const query = activityQuerySchema.parse(req.query);
    res.json(await activityService.list(query));
  },

  // The filtered list as CSV, newest first, at most 10,000 rows. The export
  // itself is recorded in Download History (type "Activity log"); a failed
  // record never blocks the file (same rule as 36A).
  async activityExport(req: Request, res: Response) {
    const started = Date.now();
    const filters = activityQuerySchema.omit({ page: true, pageSize: true }).parse(req.query);
    const person = filters.userId
      ? await prisma.user.findUnique({ where: { id: filters.userId }, select: { name: true, email: true } })
      : null;
    const logged = {
      from: filters.from?.toISOString() ?? null,
      to: filters.to?.toISOString() ?? null,
      userId: filters.userId ?? null,
      userName: person ? (person.name ?? person.email) : null,
      area: filters.area,
      result: filters.result,
    };
    let csv: string;
    let rowCount: number;
    let total: number;
    try {
      const out = await activityService.forExport(filters, ACTIVITY_EXPORT_LIMIT);
      csv = activityCsv(out.rows);
      rowCount = out.rows.length;
      total = out.total;
    } catch (err) {
      await recordDownload({
        req,
        source: 'ACTIVITY_LOG',
        format: 'CSV',
        result: 'FAILED',
        filters: logged,
        dataScope: 'ALL',
        durationMs: Date.now() - started,
        error: err instanceof Error ? err.message : String(err),
      });
      throw err;
    }
    const body = Buffer.from(csv, 'utf8');
    await recordDownload({
      req,
      source: 'ACTIVITY_LOG',
      format: 'CSV',
      result: 'SUCCESS',
      filters: logged,
      dataScope: 'ALL',
      rowCount,
      fileSizeBytes: body.length,
      durationMs: Date.now() - started,
      extra: { matching: total, truncated: total > rowCount },
    });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="activity-log.csv"');
    res.setHeader('X-Total-Count', String(total));
    res.setHeader('Access-Control-Expose-Headers', 'X-Total-Count');
    res.send(body);
  },
};
