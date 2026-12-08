import type { OrderPaymentKind } from '../../../utils/paymentSummary';
import { formatRupees } from './format';

// Phase 32 B4: the ONLY translated words that go into template PARAMETERS. Everything
// else in a parameter (names, products, order numbers, units, amounts) is inserted
// exactly as stored, in English, for both languages (§4.3).
//
// Status: ALL FINAL.
//   - {{5}} payment method: decided by the user (Q12, 2026-11-24). Exact text.
//   - {{6}} {{7}} {{8}} and the "+N more" suffix: approved by the user in B6
//     (2026-11-25), incl. the free-order fix (status "Free order" / "निःशुल्क ऑर्डर",
//     never "Paid") and the shorter Hindi paid status (no repetition of {{5}}).
// Do not edit without the user's approval.

export type Lang = 'EN' | 'HI';

/** {{5}} Payment method — Q12, exact, do not edit without the user's approval. */
export const PAYMENT_METHOD: Record<Lang, Record<OrderPaymentKind, string>> = {
  EN: {
    UNPAID: 'Cash on Delivery',
    PARTIAL: 'Part prepaid, balance due on delivery',
    PAID: 'Prepaid',
    FREE: 'Free order',
    REFUNDED: '—', // defensive; no flow produces REFUNDED
  },
  HI: {
    UNPAID: 'कैश ऑन डिलीवरी',
    PARTIAL: 'कुछ एडवांस, बाकी डिलीवरी पर।',
    PAID: 'पूरा भुगतान हो चुका है',
    FREE: 'निःशुल्क ऑर्डर',
    REFUNDED: '—',
  },
};

/**
 * {{6}} Payment status (B6, final). A free order is never called "Paid", so the
 * customer can't think they paid.
 */
export const PAYMENT_STATUS: Record<Lang, Record<OrderPaymentKind, string>> = {
  EN: { UNPAID: 'Unpaid', PARTIAL: 'Partially paid', PAID: 'Paid', FREE: 'Free order', REFUNDED: 'Refunded' },
  HI: { UNPAID: 'भुगतान बाकी है', PARTIAL: 'आंशिक भुगतान', PAID: 'भुगतान हो चुका है', FREE: 'निःशुल्क ऑर्डर', REFUNDED: 'रिफंड' },
};

/** {{7}} Amount line (a whole line, so its label can change). B6, final. */
export function amountLine(
  lang: Lang,
  kind: OrderPaymentKind,
  amounts: { total: number; paid: number; due: number }
): string {
  const due = `₹${formatRupees(amounts.due)}`;
  const paid = `₹${formatRupees(Math.max(amounts.paid, 0))}`;
  const total = `₹${formatRupees(amounts.total)}`;
  if (lang === 'EN') {
    switch (kind) {
      case 'UNPAID': return `Amount to pay on delivery: ${due}`;
      case 'PARTIAL': return `Paid ${paid}, balance due on delivery: ${due}`;
      case 'PAID': return `Amount paid: ${total}`;
      case 'FREE': return 'Nothing to pay';
      case 'REFUNDED': return 'Please contact us for payment details';
    }
  }
  switch (kind) {
    case 'UNPAID': return `डिलीवरी पर देय राशि: ${due}`;
    case 'PARTIAL': return `${paid} जमा, डिलीवरी पर बाकी: ${due}`;
    case 'PAID': return `जमा की गई राशि: ${total}`;
    case 'FREE': return 'कोई राशि देय नहीं';
    case 'REFUNDED': return 'भुगतान की जानकारी के लिए हमसे संपर्क करें';
  }
}

/**
 * Dispatch "Total amount" value (owner, 2026-12-04). The discount and the delivery
 * charge appear ONLY when not zero: "₹1,050", "₹950 (Discount: ₹100)",
 * "₹1,000 (Discount: ₹100, Delivery charge: ₹50)". No plus/minus signs.
 */
export function totalLine(
  lang: Lang,
  amounts: { total: number; discount?: number | null; deliveryCharge?: number | null }
): string {
  const parts: string[] = [];
  const discount = amounts.discount ?? 0;
  const delivery = amounts.deliveryCharge ?? 0;
  if (discount > 0) parts.push(`${lang === 'EN' ? 'Discount' : 'छूट'}: ₹${formatRupees(discount)}`);
  if (delivery > 0) parts.push(`${lang === 'EN' ? 'Delivery charge' : 'डिलीवरी शुल्क'}: ₹${formatRupees(delivery)}`);
  const total = `₹${formatRupees(amounts.total)}`;
  return parts.length ? `${total} (${parts.join(', ')})` : total;
}

/** Delivery address value when the order has no address on file (owner GO 2026-12-02). */
export const ADDRESS_FALLBACK: Record<Lang, string> = {
  EN: 'Not on file, please contact us',
  HI: 'पता उपलब्ध नहीं है, कृपया हमसे संपर्क करें',
};

/** {{8}} when the order has no Article No. yet (Q7). B6, final. */
export const TRACKING_FALLBACK: Record<Lang, string> = {
  EN: 'Will be shared soon',
  HI: 'जल्द ही साझा किया जाएगा',
};

/** Suffix when the item list is cut to fit. B6, final. */
export function moreItems(lang: Lang, n: number): string {
  return lang === 'EN' ? `… +${n} more item${n === 1 ? '' : 's'}` : `… +${n} और उत्पाद`;
}
