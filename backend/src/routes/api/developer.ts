import { Router } from 'express';
import { developerController } from '../../controllers/developer.controller';
import { asyncHandler } from '../../utils/asyncHandler';
import { authenticate } from '../../middleware/authenticate';
import { requireRole } from '../../middleware/authorize';

const router = Router();

// Phase 36A: the Developer section is Admin-only (PHASE36_TODO.md decision #5).
// No route here can change or delete a log row (36F's sign-out routes end sessions only).
router.use(authenticate, requireRole('ADMIN'));

router.get('/overview', asyncHandler(developerController.overview));
router.get('/downloads', asyncHandler(developerController.downloads));
router.get('/downloads/employees', asyncHandler(developerController.downloadEmployees));
router.get('/security', asyncHandler(developerController.security));
router.get('/security/people', asyncHandler(developerController.securityPeople));
// Phase 36D: Employee Activity (the Person filter reuses /security/people).
router.get('/activity', asyncHandler(developerController.activity));
router.get('/activity/export', asyncHandler(developerController.activityExport));
// Phase 36E: read-only System Information and Database & Storage.
router.get('/system', asyncHandler(developerController.system));
router.get('/database', asyncHandler(developerController.database));
// Phase 36F: Active Users. The two POSTs only sign out sign-in sessions; they never
// change or delete a log row.
router.get('/sessions', asyncHandler(developerController.sessions));
router.get('/sessions/people', asyncHandler(developerController.sessionPeople));
router.post('/sessions/:id/revoke', asyncHandler(developerController.revokeSession));
router.post('/users/:id/revoke-sessions', asyncHandler(developerController.revokeUserSessions));

export default router;
