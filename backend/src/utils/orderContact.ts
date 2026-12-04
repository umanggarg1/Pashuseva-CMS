import { Prisma } from '../generated/prisma/client';

// Phase 33: keeps orders in step with customer edits (PHASE33_TODO.md).
//   - An order that has NOT been dispatched follows the customer: name and phones are
//     read live, its saved delivery address is rewritten here.
//   - Every other order must keep showing what it showed. Its address is already its own
//     copy; its name/phones are copied onto it (contactName/contactPhones) just before
//     the first edit that would change them. NULL = "same as the customer now".
// "Not dispatched" is decided by deliveryStatus, never by orderStatus alone: Confirmed
// and Processing can mean either. Trashed orders are included (they can be restored).

export const undispatchedOrderWhere: Prisma.OrderWhereInput = {
  deliveryStatus: 'NOT_DISPATCHED',
  orderStatus: { notIn: ['CANCELLED', 'DELIVERED'] },
  purgedAt: null,
};

export interface ContactPhone {
  phone: string;
  label?: string | null;
  isPrimary: boolean;
  isWhatsapp?: boolean;
}

export interface FieldChange {
  from: string;
  to: string;
}

const NONE = '(none)';

/** Only the numbers that differ (added, removed, or changed label/primary/WhatsApp). */
export function diffPhones(before: ContactPhone[], after: ContactPhone[], opts: { whatsapp: boolean }): FieldChange | null {
  const describe = (p: ContactPhone) => {
    const tags = [p.isPrimary && 'primary', opts.whatsapp && p.isWhatsapp && 'WhatsApp', p.label].filter(Boolean);
    return `${p.phone}${tags.length ? ` (${tags.join(', ')})` : ''}`;
  };
  const sorted = (list: ContactPhone[]) =>
    [...list].sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary)).map(describe);
  const old = sorted(before);
  const now = sorted(after);
  const from = old.filter((p) => !now.includes(p));
  const to = now.filter((p) => !old.includes(p));
  if (!from.length && !to.length) return null;
  return { from: from.join(', ') || NONE, to: to.join(', ') || NONE };
}

/** One entry per address field that differs, e.g. "City: Narnaul" → "City: Rewari". */
export function diffFields<K extends string>(
  labels: Record<K, string>,
  before: Partial<Record<NoInfer<K>, string | null>> | null | undefined,
  after: Partial<Record<NoInfer<K>, string | null>>
): FieldChange[] {
  return (Object.keys(labels) as K[]).flatMap((key) => {
    const old = before?.[key] || null;
    const now = after[key] || null;
    return old === now ? [] : [{ from: `${labels[key]}: ${old ?? NONE}`, to: `${labels[key]}: ${now ?? NONE}` }];
  });
}

export const CUSTOMER_ADDRESS_LABELS = {
  line1: 'Address',
  line2: 'Address line 2',
  landmark: 'Landmark',
  city: 'City',
  district: 'District',
  state: 'State',
  pincode: 'PIN code',
  country: 'Country',
};

export const ORDER_ADDRESS_LABELS = {
  addressLine: 'Address',
  landmark: 'Landmark',
  city: 'City',
  district: 'District',
  state: 'State',
  pincode: 'PIN code',
  country: 'Country',
};

interface CustomerAddressValue {
  line1: string;
  landmark: string | null;
  city: string;
  district: string | null;
  state: string;
  pincode: string;
  country: string;
}

const toOrderAddress = (a: CustomerAddressValue) => ({
  addressLine: a.line1,
  landmark: a.landmark,
  city: a.city,
  district: a.district,
  state: a.state,
  pincode: a.pincode,
  country: a.country,
});

/** An order as staff should see it: the name/phones it was closed with, if it kept any. */
export function withOrderContact<
  T extends {
    contactName: string | null;
    contactPhones: Prisma.JsonValue | null;
    customer: { name: string; phones: unknown[] };
  },
>(order: T): T {
  if (order.contactName === null && order.contactPhones === null) return order;
  return {
    ...order,
    customer: {
      ...order.customer,
      name: order.contactName ?? order.customer.name,
      phones: (order.contactPhones as unknown[] | null) ?? order.customer.phones,
    },
  };
}

/**
 * Locks the customer and all their orders for the rest of the transaction, so a dispatch
 * or a new order happening at the same moment is either fully before or fully after the
 * edit. Orders first, then the customer: the same order every order transaction uses.
 */
export async function lockCustomerAndOrders(tx: Prisma.TransactionClient, customerId: number) {
  const lockOrders = () =>
    tx.$queryRaw`SELECT id FROM "Order" WHERE "customerId" = ${customerId} ORDER BY id FOR NO KEY UPDATE`;
  await lockOrders();
  await lockCustomer(tx, customerId);
  // An order created while we waited for the customer row.
  await lockOrders();
}

export async function lockCustomer(tx: Prisma.TransactionClient, customerId: number) {
  await tx.$queryRaw`SELECT id FROM "Customer" WHERE id = ${customerId} FOR NO KEY UPDATE`;
}

interface CustomerContact {
  name: string;
  phones: ContactPhone[];
  addresses: CustomerAddressValue[];
}

/**
 * Call after the customer was saved, in the same transaction, with lockCustomerAndOrders
 * already held. Returns how many undispatched orders changed.
 */
export async function syncOrdersWithCustomer(
  tx: Prisma.TransactionClient,
  customerId: number,
  before: CustomerContact,
  after: CustomerContact,
  addressChanged: boolean,
  actingUserId: number
): Promise<number> {
  const nameChanged = before.name !== after.name;
  const phonesChanged = diffPhones(before.phones, after.phones, { whatsapp: false }) !== null;
  if (!nameChanged && !phonesChanged && !addressChanged) return 0;

  const open = await tx.order.findMany({
    where: { customerId, ...undispatchedOrderWhere },
    select: { id: true, contactName: true, contactPhones: true, address: true },
  });
  const openIds = open.map((o) => o.id);

  // Raw SQL on purpose: Prisma would also move updatedAt on orders that must stay untouched.
  if (nameChanged) {
    await tx.$executeRaw`UPDATE "Order" SET "contactName" = ${before.name}
      WHERE "customerId" = ${customerId} AND "contactName" IS NULL AND NOT (id = ANY(${openIds}::int[]))`;
    await tx.$executeRaw`UPDATE "Order" SET "contactName" = NULL
      WHERE id = ANY(${openIds}::int[]) AND "contactName" IS NOT NULL`;
  }
  if (phonesChanged) {
    await tx.$executeRaw`UPDATE "Order" SET "contactPhones" = ${JSON.stringify(before.phones)}::jsonb
      WHERE "customerId" = ${customerId} AND "contactPhones" IS NULL AND NOT (id = ANY(${openIds}::int[]))`;
    await tx.$executeRaw`UPDATE "Order" SET "contactPhones" = NULL
      WHERE id = ANY(${openIds}::int[]) AND "contactPhones" IS NOT NULL`;
  }

  const newAddress = addressChanged && after.addresses[0] ? toOrderAddress(after.addresses[0]) : null;
  const history: Prisma.OrderActivityCreateManyInput[] = [];
  const changedOrders = new Set<number>();
  for (const order of open) {
    const log = (action: string, change: FieldChange) => {
      changedOrders.add(order.id);
      history.push({ orderId: order.id, action, oldValue: change.from, newValue: change.to, createdById: actingUserId });
    };
    // contactName/contactPhones are set here only if an Admin moved a dispatched order back.
    const oldName = order.contactName ?? before.name;
    if (nameChanged && oldName !== after.name) log(ORDER_CONTACT_ACTIVITY.name, { from: oldName, to: after.name });
    if (phonesChanged) {
      const oldPhones = (order.contactPhones as unknown as ContactPhone[] | null) ?? before.phones;
      const change = diffPhones(oldPhones, after.phones, { whatsapp: false });
      if (change) log(ORDER_CONTACT_ACTIVITY.phones, change);
    }
    if (newAddress) {
      const changes = diffFields(ORDER_ADDRESS_LABELS, order.address, newAddress);
      if (changes.length) {
        await tx.orderAddress.upsert({
          where: { orderId: order.id },
          update: newAddress,
          create: { ...newAddress, orderId: order.id },
        });
        changes.forEach((c) => log(ORDER_CONTACT_ACTIVITY.address, c));
      }
    }
  }
  if (history.length) await tx.orderActivity.createMany({ data: history });
  return changedOrders.size;
}

export const ORDER_CONTACT_ACTIVITY = {
  name: 'Customer name updated',
  phones: 'Customer phone updated',
  address: 'Delivery address updated',
};

/** Permanent customer deletion: no copy of their name, numbers or address history stays on orders. */
export async function scrubOrderContacts(tx: Prisma.TransactionClient, customerId: number) {
  await tx.$executeRaw`UPDATE "Order" SET "contactName" = NULL, "contactPhones" = NULL
    WHERE "customerId" = ${customerId} AND ("contactName" IS NOT NULL OR "contactPhones" IS NOT NULL)`;
  await tx.orderActivity.updateMany({
    where: { order: { customerId }, action: { in: Object.values(ORDER_CONTACT_ACTIVITY) }, newValue: { not: null } },
    data: { oldValue: '(removed)', newValue: '(removed)' },
  });
}
