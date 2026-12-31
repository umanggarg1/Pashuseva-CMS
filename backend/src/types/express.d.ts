import type { Role, DataScope } from '../generated/prisma/enums';

declare global {
  namespace Express {
    interface Request {
      user?: {
        id: number;
        role: Role | null;
        permissions: string[];
        // Phase 15 addendum — null means "use the pre-addendum role-based default",
        // not "no access." See utils/dataScope.ts.
        customerDataScope: DataScope | null;
        orderDataScope: DataScope | null;
        // Phase 36F: this browser's Session row ("this device").
        sessionId?: string;
      };
    }
  }
}

export {};
