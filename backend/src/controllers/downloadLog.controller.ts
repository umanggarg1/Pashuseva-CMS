import { Request, Response } from 'express';
import prisma from '../lib/prisma';
import { reportDownloadLogSchema } from '../schemas/developer.schema';
import {
  recordDownload,
  effectiveCustomerScope,
  effectiveOrderScope,
  type DownloadSource,
} from '../services/downloadLog.service';
import { HttpError } from '../utils/httpError';

const SOURCE: Record<'sales' | 'customers' | 'payments', DownloadSource> = {
  sales: 'SALES_REPORT',
  customers: 'CUSTOMERS_REPORT',
  payments: 'PAYMENTS_REPORT',
};

export const downloadLogController = {
  // Phase 36B: a Reports CSV was made in the browser. Same report:view gate as
  // the reports themselves (routes/api/reports.ts). Always 204 once valid: the
  // CSV is already downloaded, and recordDownload never throws.
  async reportDownload(req: Request, res: Response) {
    if (!req.user) throw new HttpError(401, 'Not authenticated');
    const body = reportDownloadLogSchema.parse(req.body);
    // The Payments report applies an employee filter for Admins only (dashboard
    // service), so only an Admin's CSV can carry one, and it must be a real user.
    let employee: { name: string | null; email: string } | null = null;
    if (body.employeeId !== undefined) {
      if (req.user.role !== 'ADMIN') throw new HttpError(400, 'The employee filter is only available to Admins.');
      employee = await prisma.user.findUnique({ where: { id: body.employeeId }, select: { name: true, email: true } });
      if (!employee) throw new HttpError(400, 'Unknown employee.');
    }
    await recordDownload({
      req,
      source: SOURCE[body.report],
      format: 'CSV',
      result: 'SUCCESS',
      filters: {
        range: body.range,
        ...(body.range === 'custom' && { from: body.from ?? null, to: body.to ?? null }),
        ...(body.method && { method: body.method }),
        ...(body.employeeId && {
          employeeId: body.employeeId,
          employeeName: employee?.name ?? employee?.email ?? null,
        }),
      },
      dataScope: body.report === 'customers' ? effectiveCustomerScope(req.user) : effectiveOrderScope(req.user),
      rowCount: body.rowCount,
      ...(body.totalAmount !== undefined && { totalAmount: body.totalAmount }),
    });
    res.status(204).end();
  },
};
