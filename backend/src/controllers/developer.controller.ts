import { Request, Response } from 'express';
import { developerService } from '../services/developer.service';
import { downloadHistoryQuerySchema } from '../schemas/developer.schema';

export const developerController = {
  async overview(_req: Request, res: Response) {
    res.json(await developerService.overview());
  },

  async downloads(req: Request, res: Response) {
    const query = downloadHistoryQuerySchema.parse(req.query);
    res.json(await developerService.listDownloads(query));
  },

  async downloadEmployees(_req: Request, res: Response) {
    res.json({ data: await developerService.downloadEmployees() });
  },
};
