import { z } from 'zod';

// Phase 36A: Developer → Download History filters. from/to are instants (the page
// turns Today / 7 days / Custom into IST day boundaries before sending them).
export const downloadHistoryQuerySchema = z.object({
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  userId: z.coerce.number().int().positive().optional(),
  format: z.enum(['all', 'EXCEL', 'PDF']).default('all'),
  scope: z.enum(['all', 'ALL', 'TEAM', 'OWN']).default('all'),
  result: z.enum(['all', 'SUCCESS', 'FAILED', 'DENIED']).default('all'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export type DownloadHistoryQuery = z.infer<typeof downloadHistoryQuerySchema>;
