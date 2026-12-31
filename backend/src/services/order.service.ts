import { Prisma } from '../generated/prisma/client';
import prisma from '../lib/prisma';
import { orderRepository } from '../repositories/order.repository';
import { customerRepository } from '../repositories/customer.repository';
import { productRepository } from '../repositories/product.repository';
import { userRepository } from '../repositories/user.repository';
import { paymentRepository } from '../repositories/payment.repository';
import { auditLogRepository } from '../repositories/auditLog.repository';
import { HttpError, NotFoundError } from '../utils/httpError';
import { hasPermission } from '../utils/permissions';
import { orderDataWhere, hasCustomerDataAccess, hasOrderDataAccess } from '../utils/dataScope';
import { computeDeletionExpiry, TRASH_RETENTION_DAYS } from '../utils/trash';
import { diffFields, lockCustomer, ORDER_ADDRESS_LABELS, ORDER_CONTACT_ACTIVITY } from '../utils/orderContact';
import { recalculateCustomerState } from '../utils/customerAutomation';
import { DEFAULT_DISPATCH_LOCATION, INDIA_POST_ARTICLE_NUMBER_REGEX } from '../constants/delivery';
import type { Role, OrderStatus, DeliveryStatus, PaymentStatus, DataScope } from '../generated/prisma/enums';
import { createHash } from 'node:crypto';
import { enqueueOrderMessage, eventKeyFor } from './messaging/message.service';
import { kickOrderMessages } from './messaging/dispatcher';
import {
  staffConsentFields,
  consentLabel,
  languageLabel,
  CONSENT_RECORDED_ACTIVITY,
  CONSENT_CHANGED_ACTIVITY,
  LANGUAGE_CHANGED_ACTIVITY,
} from '../utils/whatsappConsent';
import type {
  CreateOrderInput,
  UpdateOrderInput,
  OrderListQuery,
  OrderExportFilters,
} from '../schemas/order.schema';
import type { CreatePaymentInput } from '../schemas/payment.schema';

// Phase 11 §8: both orderStatus and deliveryStatus are "forward-only, no backward
// moves" for Employees — but ADMIN/MANAGER can freely set any value in any direction,
// as an explicit correction override. This replaces the earlier "fully manual for
// everyone" rule from the Phase 7 "manual status" work; that rule's most-valued
// behavior — re-logging IN_TRANSIT multiple times with a new location while staying in
// the same stage — still works for every role, since staying at the same index isn't a
// backward move.
//
// Phase 17: manual orderStatus PATCH only ever sends Pending/Confirmed/Processing
// (see updateOrderStatusSchema) — Out for Delivery/Delivered are reachable only via
// the deliveryStatus sync below, so they're listed here only for relative ordering.
const ORDER_STATUS_SEQUENCE = [
  'PENDING',
  'CONFIRMED',
  'PROCESSING',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
] as const;

// Phase 17: delivery progression branches after dispatch — the normal forward path,
// or (once an already-dispatched order is cancelled) the return path. Lost/Damaged
// are exceptions reachable from any in-transit point in either branch, not a step in
// either sequence. A "backward" move only means within the *same* branch — crossing
// from forward to return (or either into Lost/Damaged) is always allowed, since
// that's a real, valid transition, not a correction.
const DELIVERY_FORWARD_SEQUENCE = [
  'NOT_DISPATCHED',
  'DISPATCHED',
  'IN_TRANSIT',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
] as const;
const DELIVERY_RETURN_SEQUENCE = ['RETURN_PENDING', 'RETURN_IN_TRANSIT', 'RETURNED'] as const;
const DELIVERY_TERMINAL_STATUSES = ['DELIVERED', 'RETURNED', 'LOST', 'DAMAGED'] as const;

// Maps a normal delivery-progression status to the Order Status the system sets
// automatically — Delivery Status is the source of truth here, the app keeps Order
// Status in sync rather than either being set independently by staff. Not_Dispatched,
// Lost, and Damaged are deliberately absent: no order-status change is implied by
// any of them (Lost/Damaged need human judgment — see PHASE17_TODO.md).
const DELIVERY_TO_ORDER_STATUS: Partial<Record<DeliveryStatus, OrderStatus>> = {
  DISPATCHED: 'CONFIRMED',
  IN_TRANSIT: 'PROCESSING',
  OUT_FOR_DELIVERY: 'OUT_FOR_DELIVERY',
  DELIVERED: 'DELIVERED',
  RETURN_PENDING: 'CANCELLED',
  RETURN_IN_TRANSIT: 'CANCELLED',
  RETURNED: 'CANCELLED',
};

function assertNotBackward(
  sequence: readonly string[],
  current: string,
  next: string,
  actingUser: ActingUser,
  fieldLabel: string
) {
  if (actingUser.role === 'ADMIN' || actingUser.role === 'MANAGER') return;
  const currentIndex = sequence.indexOf(current);
  const nextIndex = sequence.indexOf(next);
  if (nextIndex < currentIndex) {
    throw new HttpError(
      400,
      `Cannot move ${fieldLabel} backward from ${current} to ${next} — ask a Manager or Admin to make this correction.`
    );
  }
}

// Delivery-status equivalent of assertNotBackward, aware of the forward/return
// branch split above — see DELIVERY_FORWARD_SEQUENCE's comment.
function assertNotBackwardDelivery(current: string, next: string, actingUser: ActingUser) {
  if (actingUser.role === 'ADMIN' || actingUser.role === 'MANAGER') return;
  if ((DELIVERY_TERMINAL_STATUSES as readonly string[]).includes(current) && next !== current) {
    throw new HttpError(
      400,
      `Cannot move delivery status away from ${current} — ask a Manager or Admin to make this correction.`
    );
  }
  if (next === 'LOST' || next === 'DAMAGED') return;
  for (const sequence of [DELIVERY_FORWARD_SEQUENCE, DELIVERY_RETURN_SEQUENCE] as const) {
    const currentIndex = (sequence as readonly string[]).indexOf(current);
    const nextIndex = (sequence as readonly string[]).indexOf(next);
    if (currentIndex !== -1 && nextIndex !== -1 && nextIndex < currentIndex) {
      throw new HttpError(
        400,
        `Cannot move delivery status backward from ${current} to ${next} — ask a Manager or Admin to make this correction.`
      );
    }
  }
}

type ActingUser = {
  id: number;
  role: Role | null;
  permissions?: string[];
  customerDataScope?: DataScope | null;
  orderDataScope?: DataScope | null;
};

// Mirrors middleware/authorize.ts's rule exactly (via the same hasPermission()
// helper) — needed here too since inline customer creation during order creation
// requires customer:create, but POST /orders itself is only gated on order:create.
function assertCanCreateCustomer(actingUser: ActingUser) {
  if (!hasPermission(actingUser, 'customer:create')) {
    throw new HttpError(403, 'You do not have permission to create customers');
  }
}

interface OrderWithItemsAndStatus {
  id: number;
  orderStatus: string;
  deliveryStatus: string;
  items: { productId: number | null; quantity: number }[];
}

// §15/§17 of phases.md describe the edit cutoff as "before delivery", but the
// example tables mix Order Status values (PENDING/CONFIRMED/PROCESSING) with Delivery
// Status values (DISPATCHED/IN_TRANSIT/DELIVERED) as if they were one sequence — even
// though §11/§12 are explicit that the two fields are independent. The only field that
// actually answers "has fulfillment physically started" is deliveryStatus, so that's
// the real gate; orderStatus only additionally blocks the terminal DELIVERED/CANCELLED
// states. See phases.md §44 for this resolution. (Phase 17: Cancel has its own,
// looser eligibility check now — see assertCancellable — since cancelling an
// already-dispatched order is now allowed, unlike editing its items/pricing.)
function assertNotDispatched(order: OrderWithItemsAndStatus, action: 'edit') {
  if (order.orderStatus === 'CANCELLED' || order.orderStatus === 'DELIVERED') {
    throw new HttpError(
      400,
      `Cannot ${action} an order that is already ${order.orderStatus.toLowerCase()}`
    );
  }
  if (order.deliveryStatus !== 'NOT_DISPATCHED') {
    throw new HttpError(
      400,
      `Cannot ${action} an order once it has been dispatched (current delivery status: ${order.deliveryStatus})`
    );
  }
}

// Phase 17: cancel is now allowed after dispatch too (triggers the return flow via
// deliveryStatus → RETURN_PENDING in orderService.cancel), so this is a much looser
// check than assertNotDispatched — only genuinely terminal states block it.
function assertCancellable(order: OrderWithItemsAndStatus) {
  if (order.orderStatus === 'CANCELLED') {
    throw new HttpError(400, 'This order is already cancelled');
  }
  if (order.deliveryStatus === 'DELIVERED') {
    throw new HttpError(400, 'Cannot cancel an order that has already been delivered');
  }
  if (order.deliveryStatus === 'RETURNED') {
    throw new HttpError(400, 'Cannot cancel an order that has already been returned');
  }
}

// Phase 19 §A: order:customerSearchAll exists specifically so an Employee can find
// *and then place an order for* a customer outside their normal Data Scope — the
// search endpoint already honors it (customerService.searchForOrder), so order
// creation's own access check has to as well, or the permission would only ever
// let someone look, never actually act on what they found.
async function assertCustomerAccessible(customerId: number, actingUser: ActingUser) {
  if (hasPermission(actingUser, 'order:customerSearchAll')) return;

  const customer = await customerRepository.findAssignmentById(customerId);
  if (!customer) throw new NotFoundError('Customer not found');

  if (hasCustomerDataAccess(actingUser, actingUser.customerDataScope, customer)) return;

  // Phase 18 follow-up: same order->customer visibility bridge as checkCustomerAccess — an
  // Employee with a still-active order assigned to them for this customer can place
  // another order for them, even without a direct customer assignment.
  if (
    actingUser.role === 'EMPLOYEE' &&
    (await orderRepository.employeeHasActiveAssignedOrderForCustomer(actingUser.id, customerId))
  ) {
    return;
  }

  throw new HttpError(403, 'You do not have access to this customer');
}

// Same rule as checkOrderAccess middleware (derived from the order's customer's live
// assignment, not Order.assignedEmployeeId — phases.md §44), reimplemented inline for
// the order-number lookup path so the numeric-id middleware doesn't need to learn a
// second identifier type (ORDER_DETAILS_UPGRADE_TODO.md §1).
function assertOrderAccessible(
  order: {
    customer: {
      assignedManagerId: number | null;
      assignedEmployees: { employeeId: number; employee?: { managedBy: { managerId: number }[] } | null }[];
    };
    assignedEmployees?: { employeeId: number }[];
  },
  actingUser: ActingUser
) {
  if (!hasOrderDataAccess(actingUser, actingUser.orderDataScope, order)) {
    throw new HttpError(403, 'You do not have access to this order');
  }
}

// Admin sees all orders; Manager/Employee scope depends on their Data Scope setting
// (Phase 15 addendum) — derived from the customer's live assignment, not
// Order.assignedEmployeeId (phases.md §44).
function buildOrderWhere(actingUser: ActingUser, query: OrderListQuery): Prisma.OrderWhereInput {
  const scope = orderDataWhere(actingUser, actingUser.orderDataScope);

  const dateFilter: Prisma.OrderWhereInput =
    query.dateFrom || query.dateTo
      ? {
          orderDate: {
            ...(query.dateFrom && { gte: query.dateFrom }),
            ...(query.dateTo && { lte: query.dateTo }),
          },
        }
      : {};

  const amountFilter: Prisma.OrderWhereInput =
    query.amountMin !== undefined || query.amountMax !== undefined
      ? {
          total: {
            ...(query.amountMin !== undefined && { gte: query.amountMin }),
            ...(query.amountMax !== undefined && { lte: query.amountMax }),
          },
        }
      : {};

  // Phase 18: scope (orderDataWhere) can now itself contain a top-level OR for an
  // Employee (customer-assignment OR order-assignment — see utils/dataScope.ts). A
  // second top-level `OR` for search, merged via spread into the same object, would
  // silently *replace* that key rather than combine with it — dropping the data-scope
  // filter entirely whenever a search term is present. Everything goes into an AND
  // array instead so scope's OR and search's OR never collide.
  const filters: Prisma.OrderWhereInput[] = [scope];
  if (query.customerId) filters.push({ customerId: query.customerId });
  // Filters by membership in the join table now, not a scalar equality.
  if (actingUser.role === 'ADMIN' && query.assignedEmployeeId) {
    filters.push({ assignedEmployees: { some: { employeeId: query.assignedEmployeeId } } });
  }
  if (query.orderStatus) filters.push({ orderStatus: query.orderStatus });
  if (query.paymentStatus) filters.push({ paymentStatus: query.paymentStatus });
  if (query.deliveryStatus) filters.push({ deliveryStatus: query.deliveryStatus });
  if (Object.keys(dateFilter).length > 0) filters.push(dateFilter);
  if (Object.keys(amountFilter).length > 0) filters.push(amountFilter);
  if (query.search) {
    filters.push({
      OR: [
        { orderNumber: { contains: query.search, mode: 'insensitive' as const } },
        { customer: { name: { contains: query.search, mode: 'insensitive' as const } } },
        { contactName: { contains: query.search, mode: 'insensitive' as const } },
        { customer: { phones: { some: { phone: { contains: query.search } } } } },
        {
          items: { some: { productSKU: { contains: query.search, mode: 'insensitive' as const } } },
        },
        {
          items: {
            some: { productName: { contains: query.search, mode: 'insensitive' as const } },
          },
        },
      ],
    });
  }

  return { AND: filters };
}

// Phase 21: Orders export — deliberately separate from buildOrderWhere above,
// not an extension of it. Export has its own smaller filter set (no search/
// pagination/sort) and its payment/delivery filters are shorthand
// (all/paid/unpaid, all/delivered/undelivered) that need mapping to real enum
// filters, unlike the list endpoint's raw enum passthrough. This is the single
// function backing the export's count and both file formats — see
// PHASE21_TODO.md decision #9: if the count and the actual file were ever
// computed from logic that could drift apart, the count shown to the user
// could silently disagree with what they download, which is worse than no
// count at all.
function buildOrderExportWhere(
  actingUser: ActingUser,
  filters: OrderExportFilters
): Prisma.OrderWhereInput {
  const scope = orderDataWhere(actingUser, actingUser.orderDataScope);
  const exportFilters: Prisma.OrderWhereInput[] = [scope];

  // dateTo is normalized to the END of that calendar day here — a bare "To: 8 Sep"
  // must include every order placed on the 8th, not exclude them by comparing
  // against 8 Sep 00:00:00 (see PHASE21_TODO.md decision #1; the existing /orders
  // list filter has this exact bug but is deliberately left as-is here, out of
  // scope for this change).
  if (filters.dateFrom || filters.dateTo) {
    const dateFilter: Prisma.DateTimeFilter = {};
    if (filters.dateFrom) dateFilter.gte = filters.dateFrom;
    if (filters.dateTo) {
      const endOfDay = new Date(filters.dateTo);
      endOfDay.setHours(23, 59, 59, 999);
      dateFilter.lte = endOfDay;
    }
    exportFilters.push({ orderDate: dateFilter });
  }

  // "Unpaid" means anything not fully paid (PENDING or PARTIAL) — same convention
  // dashboard.service.ts already uses for COD/due amounts. REFUNDED orders fall
  // under neither Paid nor Unpaid (only visible when Payment=All) — see
  // PHASE21_TODO.md decision #2.
  if (filters.payment === 'paid') {
    exportFilters.push({ paymentStatus: 'PAID' });
  } else if (filters.payment === 'unpaid') {
    exportFilters.push({ paymentStatus: { in: ['PENDING', 'PARTIAL'] } });
  }

  // "Undelivered" is everything except DELIVERED (returns/lost/damaged included) —
  // see PHASE21_TODO.md decision #3.
  if (filters.delivery === 'delivered') {
    exportFilters.push({ deliveryStatus: 'DELIVERED' });
  } else if (filters.delivery === 'undelivered') {
    exportFilters.push({ deliveryStatus: { not: 'DELIVERED' } });
  }

  if (filters.district && filters.district.toLowerCase() !== 'all') {
    exportFilters.push({
      // Phase 33: where the parcel goes (as on the label), not where the customer lives now.
      address: { district: { equals: filters.district, mode: 'insensitive' } },
    });
  }

  return { AND: exportFilters };
}

export interface OrderExportRow {
  orderNumber: string;
  orderDate: Date;
  customerName: string;
  // Raw list (not pre-joined) — both generators now show each phone on its
  // own line within the cell, but each formats/wraps it independently rather
  // than one dictating a shared pre-joined string to the other.
  phones: string[];
  pincode: string;
  articleNumber: string;
  items: { name: string; quantity: number }[];
  total: number;
  paymentStatus: PaymentStatus;
  isPaid: boolean;
  deliveryStatus: DeliveryStatus;
}

async function getExportRows(
  actingUser: ActingUser,
  filters: OrderExportFilters
): Promise<OrderExportRow[]> {
  const where = buildOrderExportWhere(actingUser, filters);
  const orders = await orderRepository.findAllForExport(where);
  return orders.map((order) => ({
    orderNumber: order.orderNumber,
    orderDate: order.orderDate,
    customerName: order.customer.name,
    phones: order.customer.phones.map((p) => p.phone),
    pincode: order.address?.pincode.trim() || '—',
    articleNumber: order.articleNumber ?? '—',
    items: order.items.map((i) => ({ name: i.productName, quantity: i.quantity })),
    total: order.total,
    paymentStatus: order.paymentStatus,
    isPaid: order.paymentStatus === 'PAID',
    deliveryStatus: order.deliveryStatus,
  }));
}

interface ResolvedItem {
  productId: number;
  productName: string;
  productSKU: string;
  unit?: string;
  quantity: number;
  unitPrice: number;
  discount: number;
  totalPrice: number;
}

// Phase 31: a discount larger than the (server-computed) subtotal would make the
// total negative — checked on create and on any edit that changes either side.
function assertDiscountWithinSubtotal(discount: number, subtotal: number) {
  if (discount > subtotal) {
    throw new HttpError(
      400,
      `Discount (₹${discount}) cannot exceed the subtotal (₹${subtotal})`
    );
  }
}

// The one function in this file that enforces the "never trust the frontend price"
// rule (phases.md §42-43): it only ever takes { productId, quantity } and looks up the
// live Product row for price/name/SKU/unit/stock — the request body's price, if a
// forged one were sent, is never read.
async function resolveOrderItems(
  items: { productId: number; quantity: number }[],
  tx: Prisma.TransactionClient
): Promise<{ resolved: ResolvedItem[]; subtotal: number }> {
  const resolved: ResolvedItem[] = [];
  let subtotal = 0;

  for (const item of items) {
    const product = await productRepository.findById(item.productId, tx);
    if (!product) throw new HttpError(400, `Product ${item.productId} not found`);
    if (!product.active) {
      throw new HttpError(400, `${product.name} is inactive and cannot be ordered`);
    }

    const decremented = await productRepository.decrementStock(item.productId, item.quantity, tx);
    if (!decremented) {
      throw new HttpError(
        400,
        `Insufficient stock for ${product.name}. Available: ${product.availableQty}, Requested: ${item.quantity}`
      );
    }

    const totalPrice = product.price * item.quantity;
    subtotal += totalPrice;
    resolved.push({
      productId: product.id,
      productName: product.name,
      productSKU: product.sku,
      unit: product.unit ?? undefined,
      quantity: item.quantity,
      unitPrice: product.price,
      discount: 0,
      totalPrice,
    });
  }

  return { resolved, subtotal };
}

export const orderService = {
  list(actingUser: ActingUser, query: OrderListQuery) {
    const where = buildOrderWhere(actingUser, query);
    const skip = (query.page - 1) * query.pageSize;
    return orderRepository.findMany(where, {
      skip,
      take: query.pageSize,
      orderBy: { [query.sortBy]: query.sortDir },
    });
  },

  // Phase 21: Orders export. exportCount and exportRows both go through
  // buildOrderExportWhere — see that function's comment for why this matters.
  exportCount(actingUser: ActingUser, filters: OrderExportFilters) {
    return orderRepository.countForExport(buildOrderExportWhere(actingUser, filters));
  },

  exportRows(actingUser: ActingUser, filters: OrderExportFilters) {
    return getExportRows(actingUser, filters);
  },

  async getById(id: number) {
    const order = await orderRepository.findById(id);
    if (!order) throw new NotFoundError('Order not found');
    return order;
  },

  async getByOrderNumber(orderNumber: string, actingUser: ActingUser) {
    const order = await orderRepository.findByOrderNumber(orderNumber);
    if (!order) throw new NotFoundError('Order not found');
    assertOrderAccessible(order, actingUser);
    return order;
  },

  // Phase 32 C2: `idempotencyKey` (from the Idempotency-Key header) makes a retried /
  // double-clicked submission return the order the first one created instead of a
  // second order (and a second WhatsApp record). It identifies ONE submission of ONE
  // form — repeat orders for the same customer/products are never blocked (§8).
  async create(input: CreateOrderInput, actingUser: ActingUser, opts: { idempotencyKey?: string } = {}) {
    const idempotencyKey = opts.idempotencyKey;
    const idempotencyHash = idempotencyKey ? hashOrderRequest(actingUser.id, input) : undefined;
    if (idempotencyKey) {
      const prior = await orderRepository.findByIdempotencyKey(idempotencyKey);
      if (prior) return replayIdempotentOrder(prior, idempotencyHash!);
    }

    // Two mutually exclusive paths (enforced by the schema's refine): order for an
    // existing customer (checked/fetched up front, as before), or create the customer
    // and the order together in one transaction (phases.md-adjacent requirement — see
    // PHASE1-6_TODO.md §2, "don't create the customer and order as two unrelated
    // operations").
    let existingCustomer: Awaited<ReturnType<typeof customerRepository.findById>> = null;
    if (input.newCustomer) {
      assertCanCreateCustomer(actingUser);
    } else {
      await assertCustomerAccessible(input.customerId!, actingUser);
      existingCustomer = await customerRepository.findById(input.customerId!);
      if (!existingCustomer) throw new NotFoundError('Customer not found');
      // Phase 19: Customer.status is now fully derived from order history — placing
      // a new order for an Inactive customer is exactly what's supposed to bring
      // them back to Active (see recalculateCustomerState below), so this used to
      // block that from ever happening. No status gate here anymore; "the customer
      // exists and isn't trashed" (already checked above) is the only requirement.
    }

    // Phase 18: who to assign is an Admin/Manager decision made on the Create Order
    // form (frontend defaults to Jitender Rajput, removable/extendable) — an Employee
    // creating their own order never sends this, so it stays empty and the order
    // simply surfaces to Admin/Manager via the customer's assignment chain instead,
    // same as before this feature existed. Ignored (not honored) if an Employee's
    // request somehow includes it, rather than trusting the client.
    const assignedEmployeeIds =
      actingUser.role === 'ADMIN' || actingUser.role === 'MANAGER'
        ? (input.assignedEmployeeIds ?? [])
        : [];
    if (assignedEmployeeIds.length > 0) {
      for (const employeeId of assignedEmployeeIds) {
        const employee = await userRepository.findById(employeeId);
        if (!employee || employee.role !== 'EMPLOYEE') {
          throw new HttpError(400, `assignedEmployeeIds contains ${employeeId}, which is not an existing Employee`);
        }
      }
    }

    let order;
    try {
    order = await prisma.$transaction(async (tx) => {
      let customerId: number;
      let addresses: {
        line1: string;
        landmark: string | null;
        city: string;
        district: string | null;
        state: string;
        pincode: string;
        country: string;
      }[];

      if (input.newCustomer) {
        const createdCustomer = await customerRepository.create(
          {
            name: input.newCustomer.name,
            email: input.newCustomer.email,
            notes: input.newCustomer.notes,
            createdById: actingUser.id,
            // Same auto-assignment rule as customerService.create — see the
            // prerequisite fix in PHASE1-6_TODO.md §1. assignedManagerId is
            // deliberately left unset for an Employee (Phase 18) — they can report
            // to several Managers now, and every one of them gets visibility via
            // the join-table fallback in utils/dataScope.ts rather than this
            // picking just one.
            assignedManagerId: actingUser.role === 'MANAGER' ? actingUser.id : undefined,
            assignedEmployeeId: actingUser.role === 'EMPLOYEE' ? actingUser.id : undefined,
            phones: input.newCustomer.phones,
            address: input.newCustomer.address,
            // Phase 32 C1: same consent/language recording as Add Customer.
            preferredLanguage: input.newCustomer.preferredLanguage,
            // Phase 32 D1: always present (required by the schema).
            ...staffConsentFields(input.newCustomer.whatsappConsent, actingUser.id),
          },
          tx
        );
        await customerRepository.recordActivity(
          createdCustomer.id,
          'Customer created',
          actingUser.id,
          undefined,
          tx
        );
        await customerRepository.recordActivity(
          createdCustomer.id,
          CONSENT_RECORDED_ACTIVITY,
          actingUser.id,
          { from: consentLabel(null), to: consentLabel(input.newCustomer.whatsappConsent), source: 'STAFF' },
          tx
        );
        customerId = createdCustomer.id;
        addresses = createdCustomer.addresses;
      } else {
        customerId = existingCustomer!.id;
        addresses = existingCustomer!.addresses;
      }

      const { resolved, subtotal } = await resolveOrderItems(input.items, tx);
      assertDiscountWithinSubtotal(input.discount, subtotal);
      const total = subtotal - input.discount + input.deliveryCharge;

      // Phase 33: re-read under lock, so an address edit saved while this order was being
      // created can't leave it with the old one. (After the product stock updates: the
      // same locking order as cancelling an order.)
      if (!input.newCustomer) {
        await lockCustomer(tx, customerId);
        addresses = await tx.customerAddress.findMany({ where: { customerId } });
      }
      const primaryAddress = addresses[0];
      const address =
        input.address ??
        (primaryAddress && {
          addressLine: primaryAddress.line1,
          landmark: primaryAddress.landmark ?? undefined,
          city: primaryAddress.city,
          district: primaryAddress.district ?? undefined,
          state: primaryAddress.state,
          pincode: primaryAddress.pincode,
          country: primaryAddress.country,
        });

      const orderNumber = await orderRepository.nextOrderNumber(tx);
      const invoiceNumber = await orderRepository.nextInvoiceNumber(tx);

      const created = await orderRepository.create(
        {
          orderNumber,
          invoiceNumber,
          customerId,
          subtotal,
          discount: input.discount,
          shipping: input.deliveryCharge,
          total,
          paymentMethod: input.paymentMethod,
          createdById: actingUser.id,
          assignedEmployeeIds,
          notes: input.notes,
          articleNumber: input.articleNumber,
          estimatedDeliveryCharges: input.estimatedDeliveryCharges,
          items: resolved,
          address,
          idempotencyKey,
          idempotencyHash,
        },
        tx
      );

      await orderRepository.recordActivity(
        created.id,
        'Order created',
        actingUser.id,
        undefined,
        undefined,
        tx
      );

      // Phase 19 §B: an Employee creating an order for a customer is automatically
      // assigned to that customer (idempotent — a no-op if already assigned). The
      // new-customer path already got this via customerRepository.create's initial
      // assignedEmployeeId above; this covers ordering for an existing customer.
      if (actingUser.role === 'EMPLOYEE' && !input.newCustomer) {
        await customerRepository.autoAssignEmployee(customerId, actingUser.id, tx);
      }

      // Phase 19 §C: a new order can only ever make its customer more "active" —
      // recalculateCustomerState both derives Customer.status from the order set it
      // now belongs to and is the only place that ever writes it (see its comment).
      await recalculateCustomerState(customerId, tx);

      await Promise.all(
        resolved.map((item) =>
          productRepository.recordStockHistory(
            {
              productId: item.productId,
              change: -item.quantity,
              reason: 'Order Placed',
              orderId: created.id,
              createdById: actingUser.id,
            },
            tx
          )
        )
      );

      // An initial payment (e.g. an advance) recorded at creation time — same ledger
      // path as addPayment, just inline in this transaction instead of a follow-up
      // request. Order.paymentStatus stays derived, never set directly (Phase 13).
      if (input.amountPaid > 0) {
        if (input.amountPaid > total) {
          throw new HttpError(
            400,
            `Amount paid (₹${input.amountPaid}) cannot exceed the order total (₹${total})`
          );
        }
        await paymentRepository.create(
          {
            orderId: created.id,
            amount: input.amountPaid,
            method: input.paymentMethod,
            createdById: actingUser.id,
          },
          tx
        );
        const newStatus = orderService.paidStatusFor(input.amountPaid, total);
        await orderRepository.setPaymentStatus(created.id, newStatus, tx);
        await orderRepository.recordActivity(
          created.id,
          'Payment added',
          actingUser.id,
          'PENDING',
          `+₹${input.amountPaid} (${input.paymentMethod}) → ${newStatus}`,
          tx
        );
        created.paymentStatus = newStatus;
      } else if (total <= 0) {
        // Phase 31: nothing is owed on a ₹0 order (free items only), so it's settled
        // from the start — shown as "Free" in the UI, PAID underneath so every
        // paid/unpaid filter, report and parcel label treats it as nothing due.
        const newStatus = orderService.paidStatusFor(0, total);
        await orderRepository.setPaymentStatus(created.id, newStatus, tx);
        created.paymentStatus = newStatus;
      }

      // Phase 32 (Create Order consent): staff recorded the existing customer's
      // WhatsApp consent while booking. Same transaction as the order (no order → no
      // change), and BEFORE the confirmation record below, so it decides that
      // message. Guarded on the value the form showed: if consent changed meanwhile
      // (e.g. the customer replied STOP), it is never overwritten.
      if (input.whatsappConsentChange && !input.newCustomer) {
        await applyOrderConsentChange(tx, customerId, input.whatsappConsentChange, actingUser.id, created.orderNumber);
      }
      // Owner decision 2026-12-24: the message language chosen while booking. Same
      // transaction, also BEFORE the confirmation record, so that message uses it.
      if (input.whatsappLanguageChange && !input.newCustomer) {
        await applyOrderLanguageChange(tx, customerId, input.whatsappLanguageChange.to, actingUser.id, created.orderNumber);
      }

      // Phase 32 C2: the order-confirmation WhatsApp record, in THIS transaction (it
      // exists only if the order commits). QUEUED or SKIPPED with the reason; nothing
      // is sent here. enqueueOrderMessage never throws — a messaging problem can't
      // block or roll back the order (savepoint inside).
      const whatsapp = await enqueueOrderMessage(tx, {
        type: 'ORDER_CONFIRMATION',
        orderId: created.id,
        actingUserId: actingUser.id,
      });

      return Object.assign(created, {
        whatsapp: { status: whatsapp.status, skipReason: whatsapp.skipReason ?? null },
      });
    // Default interactive-transaction timeout is 5000ms; against the live Neon
    // serverless DB, inline customer creation (phones + address + activity) on top of
    // per-item stock decrements can genuinely exceed that under normal network latency
    // — confirmed by hitting the real timeout live, not a hypothetical. 15s gives real
    // headroom without masking an actual hang.
    }, { timeout: 15000 });
    } catch (err) {
      // Same key submitted twice at the same moment: the second transaction hits the
      // unique idempotencyKey index (its stock changes roll back with it) — answer
      // with the order the first one created.
      if (idempotencyKey && isUniqueViolation(err)) {
        const prior = await orderRepository.findByIdempotencyKey(idempotencyKey);
        if (prior) return replayIdempotentOrder(prior, idempotencyHash!);
      }
      throw err;
    }

    // Phase 32 B8: after the order has COMMITTED, try to send its queued WhatsApp
    // message right away (fire-and-forget — never delays or affects this response;
    // the 30 s sweep picks it up otherwise). No-op when WhatsApp is disabled.
    if (order.whatsapp.status === 'QUEUED') kickOrderMessages(order.id);

    return order;
  },

  async update(id: number, input: UpdateOrderInput, actingUser: ActingUser) {
    const existing = await orderRepository.findById(id);
    if (!existing) throw new NotFoundError('Order not found');

    // Only the core item/pricing/address edit is dispatch-gated — reassigning who's
    // responsible for an order or correcting its expected delivery date are
    // administrative/tracking actions that stay useful (arguably more useful) after
    // dispatch, so they don't go through assertNotDispatched
    // (ORDER_DETAILS_UPGRADE_TODO.md §3).
    const isCoreEdit =
      input.items !== undefined ||
      input.discount !== undefined ||
      input.deliveryCharge !== undefined ||
      input.address !== undefined;
    if (isCoreEdit) {
      assertNotDispatched(existing, 'edit');
    }

    // Phase 18: assignedEmployeeIds, when present, is the full replacement set — see
    // order.repository.ts's update() and order.schema.ts's comment on this field.
    let assignedEmployeeNames: string[] | undefined;
    if (input.assignedEmployeeIds !== undefined) {
      assignedEmployeeNames = [];
      for (const employeeId of input.assignedEmployeeIds) {
        const employee = await userRepository.findById(employeeId);
        if (!employee || employee.role !== 'EMPLOYEE') {
          throw new HttpError(
            400,
            `assignedEmployeeIds contains ${employeeId}, which is not an existing Employee`
          );
        }
        assignedEmployeeNames.push(employee.name ?? employee.email);
      }
    }

    return prisma.$transaction(async (tx) => {
      const activities: { action: string; oldValue?: string; newValue?: string }[] = [];
      let subtotal = existing.subtotal;
      let resolvedItems: ResolvedItem[] | undefined;

      if (input.items) {
        for (const oldItem of existing.items) {
          if (oldItem.productId) {
            await productRepository.incrementStock(oldItem.productId, oldItem.quantity, tx);
            await productRepository.recordStockHistory(
              {
                productId: oldItem.productId,
                change: oldItem.quantity,
                reason: 'Order Items Updated',
                orderId: id,
                createdById: actingUser.id,
              },
              tx
            );
          }
        }
        const result = await resolveOrderItems(input.items, tx);
        resolvedItems = result.resolved;
        subtotal = result.subtotal;
        activities.push({ action: 'Products updated' });

        await Promise.all(
          result.resolved.map((item) =>
            productRepository.recordStockHistory(
              {
                productId: item.productId,
                change: -item.quantity,
                reason: 'Order Items Updated',
                orderId: id,
                createdById: actingUser.id,
              },
              tx
            )
          )
        );
      }

      const discount = input.discount ?? existing.discount;
      const shipping = input.deliveryCharge ?? existing.shipping;
      if (input.items !== undefined || input.discount !== undefined) {
        assertDiscountWithinSubtotal(discount, subtotal);
      }
      const total = subtotal - discount + shipping;

      // Phase 31: paymentStatus is derived from the payment ledger against the total
      // (Phase 13), so a total change has to re-derive it — and can never drop the
      // total below what's already been collected (that would silently overpay it).
      let newPaymentStatus: PaymentStatus | undefined;
      if (total !== existing.total) {
        const paidSoFar = await paymentRepository.sumForOrder(id, tx);
        if (total < paidSoFar) {
          throw new HttpError(
            400,
            `₹${paidSoFar} has already been paid; the new total ₹${total} would be less than that. Reverse a payment first.`
          );
        }
        const derived = orderService.paidStatusFor(paidSoFar, total);
        if (derived !== existing.paymentStatus) {
          newPaymentStatus = derived;
          activities.push({
            action: 'Payment status updated (total changed)',
            oldValue: existing.paymentStatus,
            newValue: derived,
          });
        }
      }

      if (input.discount !== undefined && input.discount !== existing.discount) {
        activities.push({
          action: 'Discount updated',
          oldValue: String(existing.discount),
          newValue: String(input.discount),
        });
      }
      if (input.deliveryCharge !== undefined && input.deliveryCharge !== existing.shipping) {
        activities.push({
          action: 'Delivery charge updated',
          oldValue: String(existing.shipping),
          newValue: String(input.deliveryCharge),
        });
      }
      if (input.address) {
        const newAddress = { ...input.address, country: input.address.country || 'India' };
        for (const c of diffFields(ORDER_ADDRESS_LABELS, existing.address, newAddress)) {
          activities.push({ action: ORDER_CONTACT_ACTIVITY.address, oldValue: c.from, newValue: c.to });
        }
      }
      if (input.notes !== undefined && input.notes !== existing.notes) {
        activities.push({ action: 'Notes updated' });
      }
      if (input.assignedEmployeeIds !== undefined) {
        const existingIds = existing.assignedEmployees
          .map((a) => a.employeeId)
          .sort((a, b) => a - b);
        const newIds = [...input.assignedEmployeeIds].sort((a, b) => a - b);
        const changed =
          existingIds.length !== newIds.length ||
          existingIds.some((v, i) => v !== newIds[i]);
        if (changed) {
          activities.push({
            action: 'Assigned employees changed',
            oldValue:
              existing.assignedEmployees.map((a) => a.employee.name ?? 'Unknown').join(', ') ||
              'None',
            newValue: assignedEmployeeNames!.join(', ') || 'None',
          });
        }
      }
      if (
        input.expectedDelivery !== undefined &&
        input.expectedDelivery.getTime() !== existing.expectedDelivery?.getTime()
      ) {
        activities.push({
          action: 'Expected delivery date changed',
          newValue: input.expectedDelivery.toDateString(),
        });
      }
      if (input.articleNumber !== undefined && input.articleNumber !== existing.articleNumber) {
        activities.push({
          action: 'Article number changed',
          oldValue: existing.articleNumber ?? undefined,
          newValue: input.articleNumber ?? undefined,
        });
      }
      if (
        input.estimatedDeliveryCharges !== undefined &&
        input.estimatedDeliveryCharges !== existing.estimatedDeliveryCharges
      ) {
        activities.push({
          action: 'Estimated delivery charges changed',
          oldValue: existing.estimatedDeliveryCharges?.toString(),
          newValue: input.estimatedDeliveryCharges?.toString(),
        });
      }

      const order = await orderRepository.update(
        id,
        {
          items: resolvedItems,
          subtotal,
          discount,
          shipping,
          total,
          address: input.address,
          notes: input.notes,
          assignedEmployeeIds: input.assignedEmployeeIds,
          expectedDelivery: input.expectedDelivery,
          articleNumber: input.articleNumber,
          estimatedDeliveryCharges: input.estimatedDeliveryCharges,
        },
        tx
      );
      if (newPaymentStatus) {
        await orderRepository.setPaymentStatus(id, newPaymentStatus, tx);
        order.paymentStatus = newPaymentStatus;
      }

      await Promise.all(
        activities.map((a) =>
          orderRepository.recordActivity(id, a.action, actingUser.id, a.oldValue, a.newValue, tx)
        )
      );

      return order;
    }, { timeout: 15000 });
  },

  async updateStatus(
    id: number,
    orderStatus: 'PENDING' | 'CONFIRMED' | 'PROCESSING',
    actingUser: ActingUser
  ) {
    const existing = await orderRepository.findById(id);
    if (!existing) throw new NotFoundError('Order not found');
    if (existing.orderStatus === 'CANCELLED') {
      throw new HttpError(400, 'Cannot change the status of a cancelled order');
    }
    // Phase 17: once dispatched, Order Status follows Delivery Status automatically
    // (see updateDeliveryStatus's sync) — manually setting it here would fight that.
    if (existing.deliveryStatus !== 'NOT_DISPATCHED') {
      throw new HttpError(
        400,
        'Order status now follows delivery status automatically once an order has been dispatched — update the delivery status instead.'
      );
    }
    assertNotBackward(
      ORDER_STATUS_SEQUENCE,
      existing.orderStatus,
      orderStatus,
      actingUser,
      'order status'
    );

    const order = await orderRepository.updateStatus(id, orderStatus);
    await orderRepository.recordActivity(
      id,
      'Order status changed',
      actingUser.id,
      existing.orderStatus,
      orderStatus
    );
    return order;
  },

  // Phase 13 §2/§19-20: paymentStatus is derived from SUM(payments.amount), never set
  // directly — Unpaid at 0 paid, Partially Paid while 0 < paid < total, Paid once
  // paid >= total (REFUNDED is reachable only by whatever future flow needs it; this
  // computation never produces it on its own).
  paidStatusFor(paid: number, total: number): PaymentStatus {
    // Phase 31: a ₹0 order (free items only) owes nothing — settled, not Unpaid.
    if (total <= 0) return 'PAID';
    if (paid <= 0) return 'PENDING';
    if (paid >= total) return 'PAID';
    return 'PARTIAL';
  },

  async getPayments(id: number) {
    const existing = await orderRepository.findById(id);
    if (!existing) throw new NotFoundError('Order not found');

    const payments = await paymentRepository.findByOrder(id);
    const paid = await paymentRepository.sumForOrder(id);
    return { payments, paid, remaining: existing.total - paid };
  },

  async addPayment(id: number, data: CreatePaymentInput, actingUser: ActingUser) {
    const existing = await orderRepository.findById(id);
    if (!existing) throw new NotFoundError('Order not found');
    if (existing.orderStatus === 'CANCELLED') {
      throw new HttpError(400, 'Cannot record a payment against a cancelled order');
    }

    return prisma.$transaction(async (tx) => {
      // Re-sum inside the transaction, not from a value read before it started —
      // otherwise two concurrent payments could each pass a stale "remaining balance"
      // check and together overpay the order (same class of race
      // productRepository.decrementStock already guards against for stock).
      const paidSoFar = await paymentRepository.sumForOrder(id, tx);
      const remaining = existing.total - paidSoFar;
      if (data.amount > remaining) {
        throw new HttpError(
          400,
          `Payment of ₹${data.amount} exceeds the remaining balance of ₹${remaining}`
        );
      }

      const payment = await paymentRepository.create(
        {
          orderId: id,
          amount: data.amount,
          method: data.method,
          referenceNumber: data.referenceNumber,
          paymentDate: data.paymentDate,
          notes: data.notes,
          createdById: actingUser.id,
        },
        tx
      );

      const newPaid = paidSoFar + data.amount;
      const newStatus = orderService.paidStatusFor(newPaid, existing.total);
      const order = await orderRepository.setPaymentStatus(id, newStatus, tx);
      await orderRepository.recordActivity(
        id,
        'Payment added',
        actingUser.id,
        existing.paymentStatus,
        `+₹${data.amount} (${data.method}) → ${newStatus}`,
        tx
      );

      return { order, payment };
    });
  },

  async reversePayment(
    id: number,
    paymentId: number,
    reason: string,
    actingUser: ActingUser
  ) {
    const existing = await orderRepository.findById(id);
    if (!existing) throw new NotFoundError('Order not found');

    const original = await paymentRepository.findById(paymentId);
    if (!original || original.orderId !== id) throw new NotFoundError('Payment not found');
    if (original.reversesPaymentId !== null) {
      throw new HttpError(400, 'Cannot reverse a payment that is itself a reversal');
    }
    const alreadyReversed = await paymentRepository.findReversalOf(paymentId);
    if (alreadyReversed) throw new HttpError(400, 'This payment has already been reversed');

    return prisma.$transaction(async (tx) => {
      const reversal = await paymentRepository.create(
        {
          orderId: id,
          amount: -original.amount,
          method: original.method,
          notes: reason,
          reversesPaymentId: original.id,
          createdById: actingUser.id,
        },
        tx
      );

      const paidSoFar = await paymentRepository.sumForOrder(id, tx);
      const newStatus = orderService.paidStatusFor(paidSoFar, existing.total);
      const order = await orderRepository.setPaymentStatus(id, newStatus, tx);
      await orderRepository.recordActivity(
        id,
        'Payment reversed',
        actingUser.id,
        `₹${original.amount} (${original.method})`,
        `${reason} → ${newStatus}`,
        tx
      );

      return { order, payment: reversal };
    });
  },

  async updateDeliveryStatus(
    id: number,
    data: {
      deliveryStatus: DeliveryStatus;
      location?: string;
      note?: string;
      receivedBy?: string;
      paymentCollected?: boolean;
      paymentMethod?: 'CASH' | 'ONLINE';
    },
    actingUser: ActingUser
  ) {
    const existing = await orderRepository.findById(id);
    if (!existing) throw new NotFoundError('Order not found');
    // Phase 23: an order that never left can't be "returned" — for every role,
    // Admin/Manager included. Without this, cancelling before dispatch (stock back
    // immediately) and then walking the return path to RETURNED restored stock twice.
    if (
      (DELIVERY_RETURN_SEQUENCE as readonly string[]).includes(data.deliveryStatus) &&
      existing.deliveryStatus === 'NOT_DISPATCHED'
    ) {
      throw new HttpError(400, 'This order was never dispatched — there is nothing to return.');
    }
    // Phase 24: a Not Dispatched order's only next delivery step is Dispatched — for
    // every role, Admin/Manager corrections included (they go via Dispatched first).
    // Cancelling is the separate POST /:id/cancel. Re-selecting Not Dispatched itself
    // stays allowed, same as re-logging any current status.
    if (
      existing.deliveryStatus === 'NOT_DISPATCHED' &&
      data.deliveryStatus !== 'NOT_DISPATCHED' &&
      data.deliveryStatus !== 'DISPATCHED'
    ) {
      throw new HttpError(
        400,
        'A Not Dispatched order can only be marked Dispatched (or cancelled) — it cannot skip ahead.'
      );
    }
    assertNotBackwardDelivery(existing.deliveryStatus, data.deliveryStatus, actingUser);
    // Recording a payment here needs the same authority as the dedicated payments
    // endpoint would — delivery:update alone (e.g. a rider confirming drop-off)
    // doesn't imply the ability to also touch the payment ledger.
    if (data.paymentCollected && !hasPermission(actingUser, 'payment:create')) {
      throw new HttpError(403, 'You do not have permission to record a payment');
    }

    // Phase 32: 15 s like order creation — the dispatch transition now also writes
    // the WhatsApp record (a few small queries) inside this transaction.
    const updated = await prisma.$transaction(
      (tx) => orderService.applyDeliveryStatusChange(existing, data, actingUser, tx),
      { timeout: 15000 }
    );
    // Phase 32 B8: send a just-queued dispatch message after commit (fire-and-forget).
    if (existing.deliveryStatus === 'NOT_DISPATCHED' && data.deliveryStatus === 'DISPATCHED') kickOrderMessages(id);
    return updated;
  },

  // Phase 22: the body of updateDeliveryStatus's transaction, pulled out so
  // updateArticleNumber's auto-dispatch runs the exact same status/tracking/
  // activity/order-status-sync logic inside *its* transaction instead of a copy.
  // Callers do their own pre-checks (backward-move, payment permission) first.
  async applyDeliveryStatusChange(
    existing: NonNullable<Awaited<ReturnType<typeof orderRepository.findById>>>,
    data: {
      deliveryStatus: DeliveryStatus;
      location?: string;
      note?: string;
      receivedBy?: string;
      paymentCollected?: boolean;
      paymentMethod?: 'CASH' | 'ONLINE';
    },
    actingUser: ActingUser,
    tx: Prisma.TransactionClient
  ) {
    const id = existing.id;
    let order = await orderRepository.updateDeliveryStatus(
      id,
      {
        deliveryStatus: data.deliveryStatus,
        location: data.location,
        note: data.note,
        receivedBy: data.receivedBy,
        updatedById: actingUser.id,
      },
      tx
    );
    await orderRepository.recordActivity(
      id,
      'Delivery status changed',
      actingUser.id,
      existing.deliveryStatus,
      data.deliveryStatus,
      tx
    );

    // Phase 32 C3: the dispatch WhatsApp record — ONLY on the genuine Not Dispatched →
    // Dispatched transition (both the delivery-status PATCH and the first-Article-No.
    // auto-dispatch come through here), in this same transaction. Re-logging
    // DISPATCHED, later statuses and edits never create one. The unique event key
    // means an Admin correction (Dispatched → Not Dispatched → Dispatched) or two
    // simultaneous dispatches can never create a second record (Q5).
    if (existing.deliveryStatus === 'NOT_DISPATCHED' && data.deliveryStatus === 'DISPATCHED') {
      const whatsapp = await enqueueOrderMessage(tx, {
        type: 'ORDER_DISPATCHED',
        orderId: id,
        actingUserId: actingUser.id,
      });
      if (whatsapp.status !== 'ERROR' && !whatsapp.created) {
        await orderRepository.recordActivity(
          id,
          'WhatsApp dispatch notification not created again (this order already has one) — use Resend if needed',
          actingUser.id,
          undefined,
          undefined,
          tx
        );
      }
    }

    // Phase 17: Delivery Status drives Order Status for normal progression —
    // see DELIVERY_TO_ORDER_STATUS. A cancelled order stays Cancelled regardless
    // (Return Pending/In Transit/Returned all map back to Cancelled anyway, so
    // this never fights the cancellation), it's simply never anything else.
    const mappedOrderStatus = DELIVERY_TO_ORDER_STATUS[data.deliveryStatus];
    if (mappedOrderStatus && mappedOrderStatus !== existing.orderStatus) {
      order = await orderRepository.updateStatus(id, mappedOrderStatus, tx);
      await orderRepository.recordActivity(
        id,
        'Order status auto-updated (delivery sync)',
        actingUser.id,
        existing.orderStatus,
        mappedOrderStatus,
        tx
      );
    }

    // Payment collected at the point of delivery (COD, or confirming an online
    // payment already made) — same ledger path as addPayment, just inline in this
    // transaction instead of a separate follow-up request. Only fires for the
    // DELIVERED transition itself, and only for whatever's still actually owed —
    // never double-collects if the order was already fully paid by then.
    if (data.deliveryStatus === 'DELIVERED' && data.paymentCollected) {
      const paidSoFar = await paymentRepository.sumForOrder(id, tx);
      const remaining = existing.total - paidSoFar;
      if (remaining > 0) {
        await paymentRepository.create(
          {
            orderId: id,
            amount: remaining,
            method: data.paymentMethod!,
            createdById: actingUser.id,
          },
          tx
        );
        const newPaymentStatus = orderService.paidStatusFor(paidSoFar + remaining, existing.total);
        order = await orderRepository.setPaymentStatus(id, newPaymentStatus, tx);
        await orderRepository.recordActivity(
          id,
          'Payment added',
          actingUser.id,
          existing.paymentStatus,
          `+₹${remaining} (${data.paymentMethod}) → ${newPaymentStatus}`,
          tx
        );
      }
    }

    // Stock is restored only once the return is actually confirmed back, not at
    // the moment the order was cancelled (see orderService.cancel) — the physical
    // item isn't back in the warehouse just because the customer cancelled.
    // Phase 23: and only ever once per order. If it was already put back (cancelled
    // before dispatch, or an earlier RETURNED that an Admin later corrected away
    // from and back), RETURNED is still recorded but the restock is skipped.
    const alreadyRestored =
      data.deliveryStatus === 'RETURNED' &&
      (await productRepository.hasStockRestoreForOrder(id, tx));
    if (alreadyRestored) {
      await orderRepository.recordActivity(
        id,
        'Stock already restored — not restored again',
        actingUser.id,
        undefined,
        undefined,
        tx
      );
    }
    if (data.deliveryStatus === 'RETURNED' && !alreadyRestored) {
      for (const item of existing.items) {
        if (item.productId) {
          await productRepository.incrementStock(item.productId, item.quantity, tx);
          await productRepository.recordStockHistory(
            {
              productId: item.productId,
              change: item.quantity,
              reason: 'Order Returned',
              orderId: id,
              createdById: actingUser.id,
            },
            tx
          );
        }
      }
    }

    // Phase 19 §C: every delivery status change can shift whether this order still
    // counts as "active" for its customer (most notably reaching DELIVERED or
    // RETURNED) — recalculateCustomerState re-derives Customer.status and prunes
    // any Employee's auto-assignment whose orders for this customer are all done
    // now. A no-op recompute (e.g. DISPATCHED -> IN_TRANSIT) costs one query and
    // changes nothing, which is fine — it's meant to be cheap to call anywhere.
    await recalculateCustomerState(existing.customerId, tx);

    return order;
  },

  // Phase 22: Article No. save from the Orders list or Order Details. Three paths,
  // cheapest first:
  //   - unchanged (after trim/uppercase) → no-op, nothing written;
  //   - number-only (changed/cleared, or order not eligible) → one update + one
  //     activity row, off a lean lookup — no items/payments/stock loaded;
  //   - first number on a NOT_DISPATCHED, non-cancelled order → auto-dispatch to
  //     DEFAULT_DISPATCH_LOCATION through applyDeliveryStatusChange, all in one
  //     transaction so the number never saves without the dispatch (or vice versa).
  // The format check runs only *after* the no-op compare, so re-saving an older
  // non-conforming number unchanged never fails (PHASE22_TODO.md decision #12).
  async updateArticleNumber(id: number, articleNumber: string | null, actingUser: ActingUser) {
    const current = await orderRepository.findArticleState(id);
    if (!current) throw new NotFoundError('Order not found');

    if (articleNumber === (current.articleNumber?.trim().toUpperCase() || null)) {
      return { order: current, autoDispatched: false };
    }
    if (articleNumber !== null && !INDIA_POST_ARTICLE_NUMBER_REGEX.test(articleNumber)) {
      throw new HttpError(
        400,
        'Article No. must be 2 letters, 9 digits, then IN — e.g. AB123456789IN'
      );
    }

    const shouldAutoDispatch =
      !current.articleNumber &&
      articleNumber !== null &&
      current.deliveryStatus === 'NOT_DISPATCHED' &&
      current.orderStatus !== 'CANCELLED';
    // Only the auto-dispatch path needs the full order (applyDeliveryStatusChange
    // reads total/paymentStatus/items/customerId).
    const existing = shouldAutoDispatch ? await orderRepository.findById(id) : null;

    return prisma.$transaction(async (tx) => {
      let order = await orderRepository.setArticleNumber(id, articleNumber, tx);
      await orderRepository.recordActivity(
        id,
        'Article number changed',
        actingUser.id,
        current.articleNumber ?? undefined,
        articleNumber ?? undefined,
        tx
      );

      if (existing) {
        order = await orderService.applyDeliveryStatusChange(
          existing,
          {
            deliveryStatus: 'DISPATCHED',
            location: DEFAULT_DISPATCH_LOCATION,
            note: 'Auto-dispatched on article number entry',
          },
          actingUser,
          tx
        );
      }

      return { order, autoDispatched: existing !== null };
    }, { timeout: 15000 }).then((result) => {
      // Phase 32 B8: the auto-dispatch may have queued a dispatch message — try to
      // send it after commit (fire-and-forget).
      if (result.autoDispatched) kickOrderMessages(id);
      return result;
    });
  },

  getTracking(orderId: number) {
    return orderRepository.findTracking(orderId);
  },

  async cancel(id: number, reason: string, actingUser: ActingUser) {
    const existing = await orderRepository.findById(id);
    if (!existing) throw new NotFoundError('Order not found');
    assertCancellable(existing);

    // Phase 17: an order still sitting at NOT_DISPATCHED never physically left, so
    // stock comes back immediately, same as before. Once dispatched (in any of the
    // forward in-transit states), nothing is physically back yet — start the return
    // flow instead, and only restore stock once Delivery Status reaches RETURNED
    // (see updateDeliveryStatus's sync). Lost/Damaged are left as-is: there's
    // nothing to "return," and the stock is already correctly gone either way.
    const wasInTransit = ['DISPATCHED', 'IN_TRANSIT', 'OUT_FOR_DELIVERY'].includes(
      existing.deliveryStatus
    );

    return prisma.$transaction(async (tx) => {
      if (!wasInTransit && existing.deliveryStatus === 'NOT_DISPATCHED') {
        for (const item of existing.items) {
          if (item.productId) {
            await productRepository.incrementStock(item.productId, item.quantity, tx);
            await productRepository.recordStockHistory(
              {
                productId: item.productId,
                change: item.quantity,
                reason: 'Order Cancelled',
                orderId: id,
                createdById: actingUser.id,
              },
              tx
            );
          }
        }
      }

      let order = await orderRepository.cancel(
        id,
        { cancelledById: actingUser.id, cancellationReason: reason },
        tx
      );

      await orderRepository.recordActivity(
        id,
        'Order cancelled',
        actingUser.id,
        existing.orderStatus,
        'CANCELLED',
        tx
      );

      if (wasInTransit) {
        order = await orderRepository.updateDeliveryStatus(
          id,
          { deliveryStatus: 'RETURN_PENDING', updatedById: actingUser.id },
          tx
        );
        await orderRepository.recordActivity(
          id,
          'Delivery status changed',
          actingUser.id,
          existing.deliveryStatus,
          'RETURN_PENDING',
          tx
        );
      }

      // Phase 19 §C: the immediate-restore branch above (never dispatched) makes
      // this order "done" right here — deliveryStatus never changes for it, so
      // updateDeliveryStatus's own recompute never runs for that path; this is the
      // only place it happens. The wasInTransit branch (-> RETURN_PENDING) is still
      // "active," so this recompute is a no-op there, which is correct and cheap.
      await recalculateCustomerState(existing.customerId, tx);

      return order;
    }, { timeout: 15000 });
  },

  async reorder(sourceOrderId: number, actingUser: ActingUser, opts: { idempotencyKey?: string } = {}) {
    const source = await orderRepository.findById(sourceOrderId);
    if (!source) throw new NotFoundError('Order not found');

    const items = source.items
      .filter((item): item is typeof item & { productId: number } => item.productId !== null)
      .map((item) => ({ productId: item.productId, quantity: item.quantity }));

    if (items.length === 0) {
      throw new HttpError(400, 'This order has no items that can be reordered');
    }

    // Deliberately re-resolves current prices/stock via create() rather than reusing
    // the source order's snapshotted prices — phases.md §24 is explicit about this.
    return orderService.create(
      {
        customerId: source.customerId,
        items,
        paymentMethod: source.paymentMethod,
        discount: 0,
        deliveryCharge: 0,
        amountPaid: 0,
        notes: undefined,
      },
      actingUser,
      opts
    );
  },

  getActivity(orderId: number) {
    return orderRepository.findActivity(orderId);
  },

  // Trash (Phase 3 addendum). Nothing about the order's own data changes here —
  // it's still the same order, just hidden from every normal list until restored.
  async delete(id: number, actingUser: ActingUser) {
    const existing = await orderRepository.findById(id);
    if (!existing) throw new NotFoundError('Order not found');

    const expiresAt = computeDeletionExpiry();
    const order = await orderRepository.softDelete(id, actingUser.id, expiresAt);
    await orderRepository.recordActivity(id, 'Moved to Trash', actingUser.id);
    await auditLogRepository.create({
      userId: actingUser.id,
      action: 'Deleted Order',
      meta: { orderId: id, orderNumber: existing.orderNumber, expiresAt: expiresAt.toISOString() },
    });
    return order;
  },

  async restore(id: number, actingUser: ActingUser) {
    const existing = await orderRepository.findTrashedById(id);
    if (!existing) throw new NotFoundError('This order is not in Trash');

    const order = await orderRepository.restore(id);
    await orderRepository.recordActivity(id, 'Restored from Trash', actingUser.id);
    await auditLogRepository.create({
      userId: actingUser.id,
      action: 'Restored Order',
      meta: { orderId: id, orderNumber: existing.orderNumber },
    });
    return order;
  },

  // actingUser is null when the daily purge (not an Admin) calls this. Nothing is
  // scrubbed — see orderRepository.permanentDelete's comment.
  async permanentlyDelete(id: number, actingUser: ActingUser | null) {
    const existing = await orderRepository.findTrashedById(id);
    if (!existing) throw new NotFoundError('This order is not in Trash');

    const order = await orderRepository.permanentDelete(id);
    await auditLogRepository.create({
      userId: actingUser?.id,
      action: 'Permanently Deleted Order',
      meta: {
        orderId: id,
        orderNumber: existing.orderNumber,
        reason: actingUser ? 'Admin action' : `${TRASH_RETENTION_DAYS}-day trash period expired`,
      },
    });
    return order;
  },
};

// ── Phase 32 C2: idempotent order creation helpers ─────────────────────────────

// Stable JSON (sorted keys) so the same request always hashes the same.
function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value as Record<string, unknown>)
      .sort()
      .filter((k) => (value as Record<string, unknown>)[k] !== undefined)
      .map((k) => `${JSON.stringify(k)}:${stableStringify((value as Record<string, unknown>)[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}

/**
 * Phase 32 (Create Order consent): save a consent change made while booking an order
 * for an EXISTING customer, inside the order's transaction.
 * - Written only if the customer's consent record is exactly what the form showed
 *   (value `from`, last recorded at `fromAt`), so a STOP reply or another staff change
 *   made meanwhile is never overwritten, even one that ended on the same value.
 * - If it changed meanwhile but already equals `to` (the same outcome reached another
 *   way, e.g. staff choose NO and the customer had replied STOP), nothing to do.
 * - Otherwise 409: the whole transaction, order included, rolls back, and the form
 *   shows the current value so staff can check with the customer again.
 * Recorded like any staff consent change: staff + time on the customer, plus an
 * activity entry with the previous and new value.
 */
async function applyOrderConsentChange(
  tx: Prisma.TransactionClient,
  customerId: number,
  change: { from: 'YES' | 'NO'; to: 'YES' | 'NO'; fromAt: string | null },
  actingUserId: number,
  orderNumber: string
) {
  const updated = await tx.customer.updateMany({
    where: {
      id: customerId,
      whatsappConsent: change.from,
      whatsappConsentAt: change.fromAt ? new Date(change.fromAt) : null,
      deletedAt: null,
      purgedAt: null,
    },
    data: staffConsentFields(change.to, actingUserId),
  });
  if (updated.count === 1) {
    await customerRepository.recordActivity(
      customerId,
      CONSENT_CHANGED_ACTIVITY,
      actingUserId,
      // A value never recorded (still the column default) reads "(not recorded)", not "declined".
      { from: consentLabel(change.fromAt ? change.from : null), to: consentLabel(change.to), source: 'STAFF', via: `Create Order ${orderNumber}` },
      tx
    );
    return;
  }
  const current = await tx.customer.findUnique({
    where: { id: customerId },
    select: { whatsappConsent: true, whatsappConsentSource: true, whatsappConsentAt: true },
  });
  if (current && current.whatsappConsent === change.to) return;
  const stop = current?.whatsappConsentSource === 'CUSTOMER_STOP_REPLY';
  throw new HttpError(
    409,
    `This customer's WhatsApp consent was changed while you were booking (it is now ${consentLabel(current?.whatsappConsent)}${stop ? ': the customer replied STOP on WhatsApp' : ''}). The order was NOT created. Check the consent with the customer and press Create Order again.`,
    {
      consentConflict: {
        current: current?.whatsappConsent ?? null,
        source: current?.whatsappConsentSource ?? null,
        at: current?.whatsappConsentAt ?? null,
      },
    }
  );
}

/**
 * Save the WhatsApp message language staff chose in Create Order. Unlike consent there
 * is no conflict check: the language only picks the template, and the staff member is
 * with the customer right now. History (from → to) uses the value actually saved; if it
 * already equals the choice, nothing changes and no history entry is written.
 */
async function applyOrderLanguageChange(
  tx: Prisma.TransactionClient,
  customerId: number,
  to: 'EN' | 'HI',
  actingUserId: number,
  orderNumber: string
) {
  const current = await tx.customer.findUnique({ where: { id: customerId }, select: { preferredLanguage: true } });
  if (!current || current.preferredLanguage === to) return;
  await tx.customer.update({ where: { id: customerId }, data: { preferredLanguage: to } });
  await customerRepository.recordActivity(
    customerId,
    LANGUAGE_CHANGED_ACTIVITY,
    actingUserId,
    { from: languageLabel(current.preferredLanguage), to: languageLabel(to), via: `Create Order ${orderNumber}` },
    tx
  );
}

/** sha256(acting user + canonical request body) — a reused key with different details or by another user won't match. */
function hashOrderRequest(actingUserId: number, input: unknown): string {
  return createHash('sha256').update(`${actingUserId}\n${stableStringify(input)}`).digest('hex');
}

function isUniqueViolation(err: unknown): boolean {
  return (err as { code?: string })?.code === 'P2002';
}

type IdempotentOrder = NonNullable<Awaited<ReturnType<typeof orderRepository.findByIdempotencyKey>>>;

/**
 * The same Idempotency-Key came back: same user + same details → return the order it
 * already created (with its WhatsApp status), flagged so the controller answers 200;
 * different details or another user → 422, the original order untouched.
 */
async function replayIdempotentOrder(prior: IdempotentOrder, hash: string) {
  if (prior.idempotencyHash !== hash) {
    // Phase 32 D3: the existing order number is also returned as structured data so
    // the page can link to it ("This order may already exist: ORD-…, open it").
    throw new HttpError(
      422,
      `This submission key was already used for a different order (${prior.orderNumber}). Reload the page to start a new order.`,
      { existingOrderNumber: prior.orderNumber }
    );
  }
  const message = await prisma.outboundMessage.findUnique({
    where: { eventKey: eventKeyFor('ORDER_CONFIRMATION', prior.id) },
    select: { status: true, skipReason: true },
  });
  return Object.assign(prior, {
    whatsapp: message
      ? { status: message.status === 'SKIPPED' ? 'SKIPPED' : 'QUEUED', skipReason: message.skipReason }
      : { status: 'ERROR', skipReason: null },
    idempotentReplay: true as const,
  });
}
