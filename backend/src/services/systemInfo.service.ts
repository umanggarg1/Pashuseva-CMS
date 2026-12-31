import prisma from '../lib/prisma';
import config from '../config';
import { typeSwitchesFrom } from './messaging/messagingState';
import { countPastRetention, lastLogRetentionCheck, RETENTION_YEARS } from './logRetention.service';

// Phase 36E: Developer → System Information and Database & Storage (Admin only).
// READ-ONLY: only SELECTs. Never returns a secret (no token, password, database
// address, App secret or WhatsApp credentials).

const STARTED_AT = new Date(Date.now() - process.uptime() * 1000);

// Neon Free plan storage limit (owner's Neon console, 2026-12-18). A fixed note: the
// app has no Neon account access.
export const STORAGE_LIMIT_BYTES = 1024 * 1024 * 1024;

const n = (v: unknown) => Number(v ?? 0);

export const systemInfoService = {
  async system() {
    const t0 = process.hrtime.bigint();
    await prisma.$queryRaw`SELECT 1`;
    const pingMs = Number(process.hrtime.bigint() - t0) / 1e6;

    const [version] = await prisma.$queryRaw<{ v: string }[]>`SELECT current_setting('server_version') AS v`;
    const [migrations] = await prisma.$queryRaw<{ total: bigint; applied: bigint }[]>`
      SELECT count(*) AS total, count("finished_at") AS applied FROM "_prisma_migrations" WHERE "rolled_back_at" IS NULL`;
    const [latest] = await prisma.$queryRaw<{ migration_name: string; finished_at: Date | null }[]>`
      SELECT "migration_name", "finished_at" FROM "_prisma_migrations"
      WHERE "finished_at" IS NOT NULL AND "rolled_back_at" IS NULL
      ORDER BY "migration_name" DESC LIMIT 1`;
    // Plain SELECT on purpose (not messagingState's ensureRow, which would insert).
    const [switchRow] = await prisma.$queryRaw<{ sendConfirmation: boolean | null; sendDispatch: boolean | null }[]>`
      SELECT "sendConfirmation", "sendDispatch" FROM "MessagingState" WHERE id = 1`;
    const switches = typeSwitchesFrom(switchRow);

    return {
      checkedAt: new Date().toISOString(),
      server: {
        commit: process.env.RENDER_GIT_COMMIT || null,
        branch: process.env.RENDER_GIT_BRANCH || null,
        environment: config.nodeEnv ?? null,
        startedAt: STARTED_AT.toISOString(),
        uptimeSeconds: Math.round(process.uptime()),
        nodeVersion: process.version,
      },
      database: {
        version: version?.v ?? null,
        pingMs: Math.round(pingMs * 10) / 10,
        migrations: { total: n(migrations?.total), applied: n(migrations?.applied) },
        latestMigration: latest
          ? { name: latest.migration_name, finishedAt: latest.finished_at?.toISOString() ?? null }
          : null,
      },
      whatsapp: {
        sendingEnabled: !!config.whatsapp?.enabled,
        provider: config.whatsapp?.provider ?? null,
        orderConfirmation: switches.confirmation,
        statusUpdate: switches.dispatch,
      },
    };
  },

  async database() {
    const [size] = await prisma.$queryRaw<{ bytes: bigint }[]>`SELECT pg_database_size(current_database()) AS bytes`;
    // Exact row counts per table in one query (table names come from the catalog and
    // are quoted with %I). Runs only when an Admin opens the tab.
    const tables = await prisma.$queryRaw<
      { name: string; rows: string; data_bytes: bigint; index_bytes: bigint; total_bytes: bigint }[]
    >`
      SELECT c.relname AS name,
        (xpath('/row/c/text()', query_to_xml(format('SELECT count(*) AS c FROM public.%I', c.relname), false, true, '')))[1]::text AS rows,
        pg_table_size(c.oid) AS data_bytes,
        pg_indexes_size(c.oid) AS index_bytes,
        pg_total_relation_size(c.oid) AS total_bytes
      FROM pg_class c JOIN pg_namespace ns ON ns.oid = c.relnamespace
      WHERE ns.nspname = 'public' AND c.relkind = 'r'
      ORDER BY pg_total_relation_size(c.oid) DESC, c.relname`;

    const [audit] = await prisma.$queryRaw<
      { d_rows: bigint; d_oldest: Date | null; s_rows: bigint; s_oldest: Date | null; o_rows: bigint; o_oldest: Date | null }[]
    >`
      SELECT
        count(*) FILTER (WHERE "module" = 'DOWNLOAD') AS d_rows,
        min("createdAt") FILTER (WHERE "module" = 'DOWNLOAD') AS d_oldest,
        count(*) FILTER (WHERE "module" = 'SECURITY') AS s_rows,
        min("createdAt") FILTER (WHERE "module" = 'SECURITY') AS s_oldest,
        count(*) FILTER (WHERE "module" IS NULL OR "module" NOT IN ('DOWNLOAD', 'SECURITY')) AS o_rows,
        min("createdAt") FILTER (WHERE "module" IS NULL OR "module" NOT IN ('DOWNLOAD', 'SECURITY')) AS o_oldest
      FROM "AuditLog"`;
    const others = await prisma.$queryRaw<{ name: string; rows: bigint; oldest: Date | null }[]>`
      SELECT 'OrderActivity' AS name, count(*) AS rows, min("createdAt") AS oldest FROM "OrderActivity"
      UNION ALL SELECT 'CustomerActivity', count(*), min("createdAt") FROM "CustomerActivity"
      UNION ALL SELECT 'ProductActivity', count(*), min("createdAt") FROM "ProductActivity"
      UNION ALL SELECT 'OutboundMessage', count(*), min("createdAt") FROM "OutboundMessage"
      UNION ALL SELECT 'MessageStatusEvent', count(*), min("createdAt") FROM "MessageStatusEvent"
      UNION ALL SELECT 'Session', count(*), min("createdAt") FROM "Session"`;
    const pastLimit = await countPastRetention();
    const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);
    const other = Object.fromEntries(others.map((o) => [o.name, o]));
    const keep = (key: string, label: string, kind: 'BUSINESS' | 'WHATSAPP') => ({
      key,
      label,
      rows: n(other[key]?.rows),
      oldest: iso(other[key]?.oldest),
      retention: kind === 'BUSINESS' ? ('KEPT_BUSINESS' as const) : ('KEPT_WHATSAPP' as const),
    });

    return {
      checkedAt: new Date().toISOString(),
      sizeBytes: n(size?.bytes),
      limitBytes: STORAGE_LIMIT_BYTES,
      tables: tables.map((t) => ({
        name: t.name,
        rows: n(t.rows),
        dataBytes: n(t.data_bytes),
        indexBytes: n(t.index_bytes),
        totalBytes: n(t.total_bytes),
      })),
      logs: [
        { key: 'AUDIT_DOWNLOAD', label: 'Download history', rows: n(audit?.d_rows), oldest: iso(audit?.d_oldest), retention: 'TWO_YEARS' as const },
        { key: 'AUDIT_SECURITY', label: 'Security & Login history', rows: n(audit?.s_rows), oldest: iso(audit?.s_oldest), retention: 'TWO_YEARS' as const },
        { key: 'AUDIT_OTHER', label: 'Other audit rows (Trash, WhatsApp admin actions)', rows: n(audit?.o_rows), oldest: iso(audit?.o_oldest), retention: 'KEPT' as const },
        keep('OrderActivity', 'Order history', 'BUSINESS'),
        keep('CustomerActivity', 'Customer history', 'BUSINESS'),
        keep('ProductActivity', 'Product history', 'BUSINESS'),
        keep('OutboundMessage', 'WhatsApp messages', 'WHATSAPP'),
        keep('MessageStatusEvent', 'WhatsApp delivery updates', 'WHATSAPP'),
        // Phase 36F
        { ...keep('Session', 'Sign-in sessions (Active Users)', 'BUSINESS'), retention: 'SESSIONS_30_DAYS' as const },
      ],
      cleanup: {
        retentionYears: RETENTION_YEARS,
        pastLimit,
        lastCheckedAt: lastLogRetentionCheck()?.toISOString() ?? null,
      },
    };
  },
};
