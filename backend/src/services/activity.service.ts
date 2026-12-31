import prisma from '../lib/prisma';
import { Prisma } from '../generated/prisma/client';
import { describeUserAgent } from './developer.service';
import type { ActivityQuery } from '../schemas/developer.schema';
import { CONSENT_CHANGED_ACTIVITY, CONSENT_RECORDED_ACTIVITY, LANGUAGE_CHANGED_ACTIVITY } from '../utils/whatsappConsent';

// Phase 36D (PHASE36_TODO.md section 13): Employee Activity. Read-only: one
// timeline merged from records that already exist. Nothing here writes a row
// (the CSV export's own Download History row is written by the controller).
//
// Sources: OrderActivity, CustomerActivity, ProductActivity, AuditLog. Left
// out on purpose, because they repeat one of those: StockHistory (order stock
// moves), DeliveryTracking ("Delivery status changed"), Payment ("Payment
// added / reversed"), notes ("Note added").

// WhatsApp (owner, 2026-12-31): three areas.
// - WHATSAPP_NOTIFICATIONS: every order confirmation / dispatch notification step from
//   the order's history (queued, not sent, sent, delivered, read, failed, resent, …);
// - WHATSAPP_CONSENT: consent recorded / changed and message language changed;
// - WHATSAPP (label "WhatsApp admin", key unchanged): the Admin's switches and resends.
// The one-time Phase 32 WhatsApp number backfill rows stay under Customers.
export type ActivityArea =
  | 'ORDERS'
  | 'CUSTOMERS'
  | 'PRODUCTS'
  | 'DOWNLOADS'
  | 'SECURITY'
  | 'TRASH'
  | 'WHATSAPP_NOTIFICATIONS'
  | 'WHATSAPP_CONSENT'
  | 'WHATSAPP'
  | 'OTHER';

interface RawRow {
  area: ActivityArea;
  id: number;
  at: Date;
  actor: number | null;
  // WhatsApp notification steps that came from WhatsApp itself (sent / delivered /
  // read …) have no person; credited to whoever triggered that message.
  credit: number | null;
  target: number | null;
  what: string;
  rtype: 'order' | 'customer' | 'product' | null;
  rid: number | null;
  meta: unknown;
  old_value: string | null;
  new_value: string | null;
  result: string | null;
  actor_name: string | null;
  actor_role: string | null;
  ip: string | null;
  ua: string | null;
}

// Every source in one shape. AuditLog rows get their area from the module
// (36A–36C) or, for older rows, from the action text.
// Credit for an automatic WhatsApp step: the latest message of the same kind for that
// order created at or before the step (index OutboundMessage(orderId, type)).
const UNION = Prisma.sql`
  select case when a.action like 'WhatsApp %' then 'WHATSAPP_NOTIFICATIONS' else 'ORDERS' end::text area,
         a.id, a."createdAt" at, a."createdById" actor,
         case when a."createdById" is null and a.action like 'WhatsApp %' then (
           select m."triggeredById" from "OutboundMessage" m
            where m."orderId" = a."orderId"
              and m.type::text = case when a.action like 'WhatsApp order confirmation%' then 'ORDER_CONFIRMATION'
                                      when a.action like 'WhatsApp dispatch notification%' then 'ORDER_DISPATCHED' end
              and m."createdAt" <= a."createdAt"
            order by m."createdAt" desc, m.id desc limit 1)
         end credit,
         null::int target, a.action what,
         'order'::text rtype, a."orderId" rid, null::jsonb meta, a."oldValue" old_value, a."newValue" new_value,
         null::text result, null::text actor_name, null::text actor_role, null::text ip, null::text ua
    from "OrderActivity" a
  union all
  select case when c.activity in (${CONSENT_RECORDED_ACTIVITY}, ${CONSENT_CHANGED_ACTIVITY}, ${LANGUAGE_CHANGED_ACTIVITY}) then 'WHATSAPP_CONSENT' else 'CUSTOMERS' end,
         c.id, c."createdAt", c."createdById", null, null, c.activity, 'customer', c."customerId", c.metadata::jsonb,
         null, null, null, null, null, null, null
    from "CustomerActivity" c
  union all
  select 'PRODUCTS', p.id, p."createdAt", p."createdById", null, null, p.activity, 'product', p."productId", p.metadata::jsonb,
         null, null, null, null, null, null, null
    from "ProductActivity" p
  union all
  select case
           when l.module = 'DOWNLOAD' then 'DOWNLOADS'
           when l.module = 'SECURITY' then 'SECURITY'
           when l.module is null and (l.action like 'Deleted %' or l.action like 'Restored %' or l.action like 'Permanently Deleted %') then 'TRASH'
           when l.module is null and l.action like 'WhatsApp %' then 'WHATSAPP'
           else 'OTHER'
         end,
         l.id, l."createdAt", l."userId", null, l."targetUserId", l.action, null, null, l.meta::jsonb,
         null, null, l.result, l."actorName", l."actorRole", l.ip, l."userAgent"
    from "AuditLog" l`;

function whereSql(q: Omit<ActivityQuery, 'page' | 'pageSize'>) {
  const parts: Prisma.Sql[] = [];
  if (q.from) parts.push(Prisma.sql`u.at >= ${q.from}`);
  if (q.to) parts.push(Prisma.sql`u.at < ${q.to}`);
  if (q.userId) {
    // What this person did; plus sign-in attempts on their own account, made
    // while nobody was signed in (36C rows with only the account).
    parts.push(
      // WhatsApp: also the automatic steps of messages this person triggered.
      Prisma.sql`(u.actor = ${q.userId} or (u.area = 'SECURITY' and u.actor is null and u.target = ${q.userId}) or (u.actor is null and u.credit = ${q.userId}))`
    );
  }
  if (q.area !== 'all') parts.push(Prisma.sql`u.area = ${q.area}`);
  // Only downloads and security rows have a result; every other row records a
  // completed action, so it counts as a success.
  if (q.result === 'SUCCESS') parts.push(Prisma.sql`(u.result = 'SUCCESS' or u.result is null)`);
  else if (q.result !== 'all') parts.push(Prisma.sql`u.result = ${q.result}`);
  return parts.length ? Prisma.sql`where ${Prisma.join(parts, ' and ')}` : Prisma.empty;
}

const num = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) ? v : typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : null);

// The record a row is about, from the activity table or the AuditLog meta.
function recordOf(r: RawRow): { type: 'order' | 'customer' | 'product' | 'employee'; id: number } | null {
  if (r.rtype && r.rid) return { type: r.rtype, id: r.rid };
  const m = (r.meta ?? {}) as Record<string, unknown>;
  if (num(m.orderId)) return { type: 'order', id: num(m.orderId)! };
  if (num(m.customerId)) return { type: 'customer', id: num(m.customerId)! };
  if (num(m.productId)) return { type: 'product', id: num(m.productId)! };
  if (r.area === 'TRASH' && num(m.userId)) return { type: 'employee', id: num(m.userId)! };
  if (r.area === 'SECURITY' && r.target) return { type: 'employee', id: r.target };
  return null;
}

// Display wording only (owner, 2026-12-31): the stored AuditLog text is unchanged,
// so the WhatsApp code and existing rows are untouched.
const WHAT_DISPLAY: Record<string, string> = {
  'WhatsApp message resent': 'WhatsApp message manually resent',
};

// Rows whose own details could hold personal data of a permanently deleted
// customer (old phone numbers, names, addresses): the details are not shown.
const PERSONAL_META_KEYS = ['customerName', 'name', 'productName'];

async function enrich(rows: RawRow[]) {
  const ids = (t: string) => [...new Set(rows.map(recordOf).filter((x) => x?.type === t).map((x) => x!.id))];
  const actorIds = [...new Set(rows.flatMap((r) => [r.actor, r.credit]).filter((x): x is number => x !== null))];
  const [orders, customers, products, users] = await Promise.all([
    ids('order').length
      ? prisma.order.findMany({ where: { id: { in: ids('order') } }, select: { id: true, orderNumber: true, deletedAt: true, purgedAt: true } })
      : [],
    ids('customer').length
      ? prisma.customer.findMany({ where: { id: { in: ids('customer') } }, select: { id: true, name: true, deletedAt: true, purgedAt: true } })
      : [],
    ids('product').length
      ? prisma.product.findMany({ where: { id: { in: ids('product') } }, select: { id: true, name: true, deletedAt: true } })
      : [],
    prisma.user.findMany({
      where: { id: { in: [...new Set([...actorIds, ...ids('employee')])] } },
      select: { id: true, name: true, email: true, role: true, deletedAt: true },
    }),
  ]);
  const O = new Map(orders.map((o) => [o.id, o]));
  const C = new Map(customers.map((c) => [c.id, c]));
  const P = new Map(products.map((p) => [p.id, p]));
  const U = new Map(users.map((u) => [u.id, u]));

  return rows.map((r) => {
    const rec = recordOf(r);
    let record: {
      type: 'order' | 'customer' | 'product' | 'employee';
      id: number;
      label: string;
      state: 'ACTIVE' | 'IN_TRASH' | 'DELETED';
      link: string | null;
    } | null = null;
    let personalHidden = false;
    if (rec) {
      if (rec.type === 'order') {
        const o = O.get(rec.id);
        const state = o?.purgedAt || !o ? 'DELETED' : o.deletedAt ? 'IN_TRASH' : 'ACTIVE';
        record = { ...rec, label: o?.orderNumber ?? `Order #${rec.id}`, state, link: o && state === 'ACTIVE' ? `/orders/${o.orderNumber}` : null };
      } else if (rec.type === 'customer') {
        const c = C.get(rec.id);
        const state = c?.purgedAt || !c ? 'DELETED' : c.deletedAt ? 'IN_TRASH' : 'ACTIVE';
        personalHidden = state === 'DELETED';
        record = { ...rec, label: c?.name ?? `Customer #${rec.id}`, state, link: c && state === 'ACTIVE' ? `/customers/${c.id}` : null };
      } else if (rec.type === 'product') {
        const p = P.get(rec.id);
        const state = !p ? 'DELETED' : p.deletedAt ? 'IN_TRASH' : 'ACTIVE';
        record = { ...rec, label: p?.name ?? `Product #${rec.id}`, state, link: p && state === 'ACTIVE' ? `/products/${p.id}` : null };
      } else {
        const u = U.get(rec.id);
        record = {
          ...rec,
          label: u?.name ?? u?.email ?? `Employee #${rec.id}`,
          state: u?.deletedAt ? 'DELETED' : 'ACTIVE',
          link: `/developer/activity?userId=${rec.id}`,
        };
      }
    }

    const actor = r.actor ? U.get(r.actor) : undefined;
    const credited = !r.actor && r.credit ? U.get(r.credit) : undefined;
    // AuditLog rows from 36A on stored the name and role at the time; the
    // other sources did not, so the current ones are shown and marked as such.
    const atTheTime = !!r.actor_role;
    const meta = (r.meta ?? {}) as Record<string, unknown>;
    const details: Record<string, unknown> = {};
    if (r.old_value !== null || r.new_value !== null) details.change = { from: r.old_value, to: r.new_value };
    if (!personalHidden) {
      for (const [k, v] of Object.entries(meta)) {
        if (k === 'forwardedFor' || k === 'userId') continue;
        details[k] = v;
      }
    } else {
      for (const [k, v] of Object.entries(meta)) {
        if (PERSONAL_META_KEYS.includes(k) || k === 'from' || k === 'to') continue;
        if (k === 'forwardedFor') continue;
        details[k] = v;
      }
    }
    return {
      key: `${r.area}-${r.id}`,
      area: r.area,
      id: r.id,
      createdAt: r.at,
      userId: r.actor,
      actorName: r.actor_name ?? actor?.name ?? actor?.email ?? null,
      actorRole: r.actor_role ?? actor?.role ?? null,
      actorAtTheTime: atTheTime,
      actorDeleted: !!actor?.deletedAt,
      // An automatic WhatsApp step: whose message it was.
      creditedToId: credited ? credited.id : null,
      creditedToName: credited ? (credited.name ?? credited.email) : null,
      what: (r.area === 'WHATSAPP' && WHAT_DISPLAY[r.what]) || r.what,
      record,
      details: Object.keys(details).length ? details : null,
      detailsHidden: personalHidden,
      result: (r.result as 'SUCCESS' | 'FAILED' | 'DENIED' | null) ?? null,
      ip: r.ip,
      device: describeUserAgent(r.ua),
    };
  });
}

export type ActivityRow = Awaited<ReturnType<typeof enrich>>[number];

export const activityService = {
  async list(q: ActivityQuery) {
    const where = whereSql(q);
    const [rows, count] = await Promise.all([
      prisma.$queryRaw<RawRow[]>`select * from (${UNION}) u ${where}
        order by u.at desc, u.area, u.id desc limit ${q.pageSize} offset ${(q.page - 1) * q.pageSize}`,
      prisma.$queryRaw<{ n: bigint }[]>`select count(*) n from (${UNION}) u ${where}`,
    ]);
    return { data: await enrich(rows), total: Number(count[0].n), page: q.page, pageSize: q.pageSize };
  },

  // Up to `limit` rows of the same filtered list, newest first, for the CSV.
  async forExport(q: Omit<ActivityQuery, 'page' | 'pageSize'>, limit: number) {
    const where = whereSql(q);
    const [rows, count] = await Promise.all([
      prisma.$queryRaw<RawRow[]>`select * from (${UNION}) u ${where} order by u.at desc, u.area, u.id desc limit ${limit}`,
      prisma.$queryRaw<{ n: bigint }[]>`select count(*) n from (${UNION}) u ${where}`,
    ]);
    return { rows: await enrich(rows), total: Number(count[0].n) };
  },

};
