import type { ActivityRow } from './activity.service';

// Phase 36D: the Employee Activity CSV (made on the server, newest first).

export const ACTIVITY_EXPORT_LIMIT = 10_000;

const AREA_LABEL: Record<string, string> = {
  ORDERS: 'Orders',
  CUSTOMERS: 'Customers',
  PRODUCTS: 'Products',
  DOWNLOADS: 'Downloads',
  SECURITY: 'Sign-in & security',
  TRASH: 'Trash',
  WHATSAPP_NOTIFICATIONS: 'WhatsApp notifications',
  WHATSAPP_CONSENT: 'WhatsApp consent',
  WHATSAPP: 'WhatsApp admin',
  OTHER: 'Other',
};
const STATE_LABEL: Record<string, string> = { ACTIVE: '', IN_TRASH: 'In Trash', DELETED: 'Permanently deleted' };

const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;
export function istText(d: Date): string {
  const t = new Date(d.getTime() + IST_OFFSET_MS).toISOString();
  return `${t.slice(0, 10)} ${t.slice(11, 19)} IST`;
}

const roleText = (r: string | null) => (r ? r.charAt(0) + r.slice(1).toLowerCase() : '');

function valueText(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'object') {
    const o = v as Record<string, unknown>;
    if (!Array.isArray(o) && 'from' in o && 'to' in o) {
      // A first value (nothing before) is written as just the new value.
      if (!valueText(o.from)) return valueText(o.to);
      return `${valueText(o.from)} → ${valueText(o.to) || '—'}`;
    }
    return JSON.stringify(v);
  }
  return String(v);
}

export function detailsText(details: Record<string, unknown> | null): string {
  if (!details) return '';
  return Object.entries(details)
    .map(([k, v]) => (k === 'change' ? valueText(v) : `${k}: ${valueText(v)}`))
    .join('; ');
}

// Quotes every cell; a cell that a spreadsheet would run as a formula gets a
// leading apostrophe (CSV injection).
function cell(v: string): string {
  const safe = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function activityCsv(rows: ActivityRow[]): string {
  const header = [
    'Date & time (IST)',
    'Person',
    'Role',
    'Role recorded',
    'Area',
    'What happened',
    'Details',
    'Record',
    'Record state',
    'Result',
    'IP address',
  ];
  const lines = rows.map((r) =>
    [
      istText(new Date(r.createdAt)),
      r.actorName ??
        (r.area === 'SECURITY'
          ? 'Not signed in'
          : r.area === 'WHATSAPP_NOTIFICATIONS'
            ? `Automatic (WhatsApp)${r.creditedToName ? ` for ${r.creditedToName}` : ''}`
            : 'System'),
      roleText(r.actorRole),
      r.actorRole ? (r.actorAtTheTime ? 'At the time' : 'Current') : '',
      AREA_LABEL[r.area] ?? r.area,
      r.what,
      r.detailsHidden ? `${detailsText(r.details)}${r.details ? '; ' : ''}(personal details of a permanently deleted customer not shown)` : detailsText(r.details),
      r.record?.label ?? '',
      r.record ? STATE_LABEL[r.record.state] : '',
      r.result ?? 'SUCCESS',
      r.ip ?? '',
    ]
      .map((v) => cell(String(v)))
      .join(',')
  );
  // BOM so Excel opens the ₹ / → characters correctly.
  return '\uFEFF' + [header.map(cell).join(','), ...lines].join('\r\n') + '\r\n';
}
