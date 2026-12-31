import { z } from 'zod';
import { customerInputSchema } from './customer.schema';

export const orderIdParamSchema = z.object({
  id: z.coerce.number().int().positive(),
});

export const orderNumberParamSchema = z.object({
  orderNumber: z.string().min(1),
});

export const orderStatusSchema = z.enum([
  'PENDING',
  'CONFIRMED',
  'PROCESSING',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
  'CANCELLED',
]);
export const paymentStatusSchema = z.enum(['PENDING', 'PARTIAL', 'PAID', 'REFUNDED']);
export const deliveryStatusSchema = z.enum([
  'NOT_DISPATCHED',
  'DISPATCHED',
  'IN_TRANSIT',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
  'RETURN_PENDING',
  'RETURN_IN_TRANSIT',
  'RETURNED',
  'LOST',
  'DAMAGED',
]);
export const paymentMethodSchema = z.enum([
  'CASH',
  'UPI',
  'BANK_TRANSFER',
  'CARD',
  'ONLINE',
  'OTHER',
]);

const orderItemInputSchema = z.object({
  productId: z.coerce.number().int().positive(),
  quantity: z.coerce.number().int().positive(),
});

// Both optional/reference-only fields (§ "Changes to Order", 2026-08-20) — an article
// number may not be known at creation time, and estimatedDeliveryCharges is
// informational only, never folded into subtotal/discount/shipping/total anywhere.
// Normalized so "", null, and "   " never coexist as distinct stored values: a key
// entirely absent from the request means "don't touch" (Prisma ignores `undefined`
// in update data), while an explicitly empty/whitespace value means "clear it"
// (mapped to `null`, which Prisma writes as an actual NULL).
const articleNumberSchema = z
  .string()
  .trim()
  .optional()
  .transform((v) => (v === undefined ? undefined : v === '' ? null : v));
const estimatedDeliveryChargesSchema = z.preprocess(
  (v) => (v === '' ? null : v),
  z.coerce.number().min(0).nullable().optional()
);

const orderAddressInputSchema = z.object({
  addressLine: z.string().min(1),
  landmark: z.string().optional(),
  city: z.string().min(1),
  district: z.string().optional(),
  state: z.string().min(1),
  pincode: z.string().min(1),
  country: z.string().optional(),
});

// customerId and newCustomer are mutually exclusive — either order for an existing
// customer, or create the customer and the order together in one transaction (see
// PHASE1-6_TODO.md §2). Exactly one must be present.
export const createOrderSchema = z
  .object({
    customerId: z.coerce.number().int().positive().optional(),
    newCustomer: customerInputSchema.optional(),
    items: z.array(orderItemInputSchema).min(1, 'At least one product is required'),
    paymentMethod: paymentMethodSchema,
    discount: z.coerce.number().min(0).default(0),
    deliveryCharge: z.coerce.number().min(0).default(0),
    // An initial payment recorded at creation time (e.g. an advance) — same ledger
    // path as orderService.addPayment, just folded into the creation transaction.
    // Defaults to 0 (Unpaid), matching every order created before this field existed.
    amountPaid: z.coerce.number().min(0).default(0),
    address: orderAddressInputSchema.optional(),
    notes: z.string().optional(),
    articleNumber: articleNumberSchema,
    estimatedDeliveryCharges: estimatedDeliveryChargesSchema,
    // Phase 18: several employees can share one order. Admin/Manager decide this at
    // creation time (frontend defaults to Jitender Rajput, removable/extendable);
    // absent entirely (e.g. an Employee creating their own order) means no employee
    // is assigned yet — it surfaces to Admin/Manager via the customer's assignment
    // chain instead, same as before this feature existed.
    assignedEmployeeIds: z.array(z.coerce.number().int().positive()).optional(),
    // Phase 32 (Create Order consent): staff changed an EXISTING customer's WhatsApp
    // consent while booking. Sent only when changed: `from` is the value the form
    // showed, `to` the staff's choice. Saved in the order's transaction, and only if
    // the customer's consent record is unchanged since the form loaded (a STOP reply
    // or another change made meanwhile is never overwritten).
    whatsappConsentChange: z
      .object({
        from: z.enum(['YES', 'NO']),
        to: z.enum(['YES', 'NO']),
        // When the shown value was last recorded (null = never). Any consent change
        // since the form loaded (incl. a STOP reply) is then detected, even one that
        // ended on the same value.
        fromAt: z.string().datetime().nullable(),
      })
      .refine((c) => c.from !== c.to, { message: 'whatsappConsentChange must change the value' })
      .optional(),
    // Owner decision 2026-12-24: staff changed an EXISTING customer's WhatsApp message
    // language while booking. Sent only when changed. Saved in the order's transaction,
    // before the confirmation is queued, so the confirmation uses it.
    whatsappLanguageChange: z
      .object({ from: z.enum(['EN', 'HI']), to: z.enum(['EN', 'HI']) })
      .refine((c) => c.from !== c.to, { message: 'whatsappLanguageChange must change the value' })
      .optional(),
  })
  .refine((data) => Boolean(data.customerId) !== Boolean(data.newCustomer), {
    message: 'Provide exactly one of customerId or newCustomer',
    path: ['customerId'],
  })
  .refine((data) => !(data.whatsappConsentChange && data.newCustomer), {
    message: 'whatsappConsentChange is only for an existing customer (a new customer has its own whatsappConsent)',
    path: ['whatsappConsentChange'],
  })
  .refine((data) => !(data.whatsappLanguageChange && data.newCustomer), {
    message: 'whatsappLanguageChange is only for an existing customer (a new customer has its own preferredLanguage)',
    path: ['whatsappLanguageChange'],
  });

export const updateOrderSchema = z.object({
  items: z.array(orderItemInputSchema).min(1).optional(),
  discount: z.coerce.number().min(0).optional(),
  deliveryCharge: z.coerce.number().min(0).optional(),
  address: orderAddressInputSchema.optional(),
  notes: z.string().optional(),
  // Phase 18: replaces the old scalar assignedEmployeeId — the full set of employees
  // assigned to the order, sent as a complete replacement list on every edit (not a
  // diff), same convention as UserPermission-style join arrays elsewhere.
  assignedEmployeeIds: z.array(z.coerce.number().int().positive()).optional(),
  expectedDelivery: z.coerce.date().optional(),
  articleNumber: articleNumberSchema,
  estimatedDeliveryCharges: estimatedDeliveryChargesSchema,
});

// Phase 22: PATCH /orders/:id/article-number. Only normalizes here (trim +
// uppercase, '' → null = clear) — the India Post format check is deliberately in
// orderService.updateArticleNumber, *after* its no-op compare, so re-saving an
// older non-conforming number unchanged doesn't fail validation.
export const updateArticleNumberSchema = z.object({
  articleNumber: z
    .string()
    .transform((v) => v.trim().toUpperCase())
    .transform((v) => (v === '' ? null : v)),
});

export const cancelOrderSchema = z.object({
  reason: z.string().min(1),
});

// Phase 17: manual PATCH is only for the pre-dispatch workflow (Pending → Confirmed
// → Processing) — every other module in this codebase (Customer, Product, Category)
// already uses a dedicated PATCH /:id/status route, so this follows that convention.
// Out for Delivery/Delivered are reachable only via the Delivery Status sync (see
// orderService.updateDeliveryStatus's DELIVERY_TO_ORDER_STATUS), and Cancelled only
// via POST /:id/cancel — neither is settable directly here.
export const updateOrderStatusSchema = z.object({
  orderStatus: z.enum(['PENDING', 'CONFIRMED', 'PROCESSING']),
});

// Only meaningful when deliveryStatus is DELIVERED — lets staff record a payment
// collected at the point of delivery (COD, or confirming an online payment already
// made) in the same action as marking the order Delivered, instead of a separate
// trip to the Payments section. paymentMethod is required only when
// paymentCollected is true — recording "Unpaid" needs no method at all.
export const updateDeliveryStatusSchema = z
  .object({
    deliveryStatus: deliveryStatusSchema,
    location: z.string().min(1).optional(),
    note: z.string().optional(),
    receivedBy: z.string().min(1).optional(),
    paymentCollected: z.boolean().optional(),
    paymentMethod: z.enum(['CASH', 'ONLINE']).optional(),
  })
  .refine((data) => !data.paymentCollected || data.paymentMethod !== undefined, {
    message: 'paymentMethod is required when paymentCollected is true',
    path: ['paymentMethod'],
  });

export const orderListQuerySchema = z.object({
  search: z.string().optional(),
  customerId: z.coerce.number().int().positive().optional(),
  assignedEmployeeId: z.coerce.number().int().positive().optional(),
  orderStatus: orderStatusSchema.optional(),
  paymentStatus: paymentStatusSchema.optional(),
  deliveryStatus: deliveryStatusSchema.optional(),
  dateFrom: z.coerce.date().optional(),
  dateTo: z.coerce.date().optional(),
  amountMin: z.coerce.number().min(0).optional(),
  amountMax: z.coerce.number().min(0).optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(100).default(20),
  sortBy: z.enum(['orderDate', 'total', 'orderNumber']).default('orderDate'),
  sortDir: z.enum(['asc', 'desc']).default('desc'),
});

// Phase 21: Orders export (count/Excel/PDF all share this — see
// order.service.ts's buildOrderExportWhere). Deliberately a separate, smaller
// schema from orderListQuerySchema rather than reusing it — export has no
// pagination/sort/search, and its payment/delivery filters are shorthand
// (all/paid/unpaid, all/delivered/undelivered) mapped to real enum filters in
// the service layer, not raw enum values from the client.
export const orderExportFiltersSchema = z.object({
  dateFrom: z.coerce.date().optional(),
  dateTo: z.coerce.date().optional(),
  payment: z.enum(['all', 'paid', 'unpaid']).default('all'),
  // 'all' (or omitted) means no restriction — validated as a plain string here,
  // not an enum, since the set of real districts is data-driven (see
  // customerService.getDistinctDistricts), not a fixed list.
  district: z.string().optional(),
  delivery: z.enum(['all', 'delivered', 'undelivered']).default('all'),
});

export type OrderIdParam = z.infer<typeof orderIdParamSchema>;
export type OrderNumberParam = z.infer<typeof orderNumberParamSchema>;
export type CreateOrderInput = z.infer<typeof createOrderSchema>;
export type UpdateOrderInput = z.infer<typeof updateOrderSchema>;
export type CancelOrderInput = z.infer<typeof cancelOrderSchema>;
export type UpdateDeliveryStatusInput = z.infer<typeof updateDeliveryStatusSchema>;
export type OrderListQuery = z.infer<typeof orderListQuerySchema>;
export type OrderExportFilters = z.infer<typeof orderExportFiltersSchema>;
