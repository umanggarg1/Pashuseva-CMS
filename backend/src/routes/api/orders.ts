import { Router } from 'express';
import { orderController } from '../../controllers/order.controller';
import { asyncHandler } from '../../utils/asyncHandler';
import { authenticate } from '../../middleware/authenticate';
import { authorize, authorizeOrderDownload } from '../../middleware/authorize';
import { checkOrderAccess } from '../../middleware/checkAccess';
import { messagingController } from '../../controllers/messaging.controller';

const router = Router();

router.use(authenticate);

// Phase 32 C6: an order's WhatsApp messages. Every route is behind checkOrderAccess
// (same Data Scope as the order itself); preview/resend additionally need
// message:resend. Registered before GET /:id for clarity (distinct paths anyway).
router.get('/:id/messages', authorize('order:view'), checkOrderAccess, asyncHandler(messagingController.listForOrder));
router.get('/:id/messages/preview', authorize('message:resend'), checkOrderAccess, asyncHandler(messagingController.preview));
router.post('/:id/messages/resend', authorize('message:resend'), checkOrderAccess, asyncHandler(messagingController.resend));

// GET /api/orders — scoped per role inside the service (Admin: all, Manager: team, Employee: own)
router.get('/', authorize('order:view'), asyncHandler(orderController.list));

// Access to the target customer is checked inside the service (there's no :id route
// param to run checkCustomerAccess against at creation time) — see phases.md §3.
router.post('/', authorize('order:create'), asyncHandler(orderController.create));

// Must be registered before GET /:id — otherwise Express's numeric :id param would
// greedily match "number" as the id value and never reach this handler. Access is
// checked inside orderService.getByOrderNumber (no :id param here for checkOrderAccess
// to run against) — see ORDER_DETAILS_UPGRADE_TODO.md §1.
router.get(
  '/number/:orderNumber',
  authorize('order:view'),
  asyncHandler(orderController.getByOrderNumber)
);

// Phase 21: Orders export — same reason as /number/:orderNumber above, these must
// come before GET /:id. Gated on order:export (Phase 21 addendum — was order:view
// originally; a bulk Excel/PDF of every order is its own data-egress grant now).
// orderService.exportCount/exportRows still apply the same Data Scope as the normal
// list on top, so an export never returns rows the caller couldn't already see.
router.get('/export/count', authorize('order:export'), asyncHandler(orderController.exportCount));
// Phase 36A: the Excel/PDF routes use authorizeOrderDownload, which is the same
// order:export check but also writes a DENIED row to the download history.
router.get('/export/excel', authorizeOrderDownload('EXCEL'), asyncHandler(orderController.exportExcel));
router.get('/export/pdf', authorizeOrderDownload('PDF'), asyncHandler(orderController.exportPdf));

router.get(
  '/:id',
  authorize('order:view'),
  checkOrderAccess,
  asyncHandler(orderController.getById)
);

router.patch(
  '/:id',
  authorize('order:update'),
  checkOrderAccess,
  asyncHandler(orderController.update)
);

router.patch(
  '/:id/status',
  authorize('order:update'),
  checkOrderAccess,
  asyncHandler(orderController.updateStatus)
);

router.post(
  '/:id/cancel',
  authorize('order:cancel'),
  checkOrderAccess,
  asyncHandler(orderController.cancel)
);

// Reordering creates a brand-new order, so it needs order:create — but checkOrderAccess
// still gates it on the *source* order, since that's what :id refers to here.
router.post(
  '/:id/reorder',
  authorize('order:create'),
  checkOrderAccess,
  asyncHandler(orderController.reorder)
);

router.get(
  '/:id/payments',
  authorize('payment:view'),
  checkOrderAccess,
  asyncHandler(orderController.getPayments)
);
router.post(
  '/:id/payments',
  authorize('payment:create'),
  checkOrderAccess,
  asyncHandler(orderController.addPayment)
);
router.post(
  '/:id/payments/:paymentId/reverse',
  authorize('payment:edit'),
  checkOrderAccess,
  asyncHandler(orderController.reversePayment)
);

// Phase 7 will eventually move this into a dedicated delivery API (phases.md §29).
router.patch(
  '/:id/delivery-status',
  authorize('delivery:update'),
  checkOrderAccess,
  asyncHandler(orderController.updateDeliveryStatus)
);

// Phase 22: Article No. save from the Orders list / Order Details. delivery:update,
// not order:update — saving a first number can auto-dispatch the order (see
// orderService.updateArticleNumber), which is a delivery change.
router.patch(
  '/:id/article-number',
  authorize('delivery:update'),
  checkOrderAccess,
  asyncHandler(orderController.updateArticleNumber)
);

router.get(
  '/:id/tracking',
  authorize('order:view'),
  checkOrderAccess,
  asyncHandler(orderController.getTracking)
);

router.get(
  '/:id/notes',
  authorize('order:view'),
  checkOrderAccess,
  asyncHandler(orderController.listNotes)
);
router.post(
  '/:id/notes',
  authorize('order:view'),
  checkOrderAccess,
  asyncHandler(orderController.addNote)
);

router.get(
  '/:id/activity',
  authorize('order:view'),
  checkOrderAccess,
  asyncHandler(orderController.getActivity)
);

// Parcel Summary / shipping label — regenerated fresh from the Order/Customer/Product
// records on every request (no stored file), so it always reflects current data.
router.get(
  '/:id/parcel-summary',
  authorize('order:view'),
  checkOrderAccess,
  asyncHandler(orderController.getParcelSummaryPdf)
);

// Move to Trash (Phase 3 addendum).
router.delete(
  '/:id',
  authorize('order:delete'),
  checkOrderAccess,
  asyncHandler(orderController.delete)
);

export default router;
