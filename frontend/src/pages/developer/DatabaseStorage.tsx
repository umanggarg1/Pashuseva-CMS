import { useQuery } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import ErrorState from '@/components/ErrorState';
import { apiFetch } from '@/lib/api';
import { formatIst, RETENTION_LABEL, sizeText, type DatabaseInfo } from '@/lib/developer';

// Phase 36E: Developer → Database & Storage (Admin only). The server runs read-only
// queries only when this tab is opened (or Refresh is clicked).

const num = (v: number) => v.toLocaleString('en-IN');
const day = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric' }) : '—';

export default function DatabaseStorage() {
  const query = useQuery({
    queryKey: ['developer', 'database'],
    queryFn: () => apiFetch<DatabaseInfo>('/developer/database'),
  });

  if (query.isError) return <ErrorState message="Could not load the database information." onRetry={() => query.refetch()} />;
  const d = query.data;
  const pct = d ? Math.min(100, (d.sizeBytes / d.limitBytes) * 100) : 0;
  const tablesTotal = d ? d.tables.reduce((sum, t) => sum + t.totalBytes, 0) : 0;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">{d ? `Checked ${formatIst(d.checkedAt)}` : 'Checking…'}</p>
        <Button variant="outline" size="sm" onClick={() => query.refetch()} disabled={query.isFetching}>
          <RefreshCw className="mr-1 h-4 w-4" />
          Refresh
        </Button>
      </div>

      {!d ? (
        <Skeleton className="h-96 w-full" />
      ) : (
        <>
          <Card data-testid="db-size">
            <CardHeader className="pb-2">
              <CardTitle className="text-base">Database size</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="text-2xl font-semibold">{sizeText(d.sizeBytes)}</span>
                <span className="text-muted-foreground">of {sizeText(d.limitBytes)} (Neon Free plan)</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded bg-muted" aria-label={`${pct.toFixed(1)}% used`}>
                <div className="h-full bg-primary" style={{ width: `${Math.max(pct, 0.5)}%` }} />
              </div>
              <p className="text-muted-foreground">
                CRM tables: {sizeText(tablesTotal)}. The rest is PostgreSQL&apos;s own system data. The Neon console shows
                a larger number because it also counts Neon&apos;s own history and overhead.
              </p>
            </CardContent>
          </Card>

          <Card data-testid="db-logs">
            <CardHeader className="pb-2">
              <CardTitle className="text-base">Logs and history</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>What</TableHead>
                      <TableHead className="text-right">Rows</TableHead>
                      <TableHead>Oldest</TableHead>
                      <TableHead>Rule</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {d.logs.map((l) => (
                      <TableRow key={l.key}>
                        <TableCell className="font-medium">{l.label}</TableCell>
                        <TableCell className="text-right tabular-nums">{num(l.rows)}</TableCell>
                        <TableCell className="whitespace-nowrap">{day(l.oldest)}</TableCell>
                        <TableCell className="text-muted-foreground">{RETENTION_LABEL[l.retention]}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              <p className="text-sm text-muted-foreground" data-testid="cleanup-status">
                Daily clean-up: rows older than {d.cleanup.retentionYears} years waiting to be deleted:{' '}
                <span className="font-medium text-foreground">{num(d.cleanup.pastLimit)}</span>.
                {d.cleanup.lastCheckedAt ? ` Last checked ${formatIst(d.cleanup.lastCheckedAt)}.` : ''} Only download and
                security history is ever cleaned up.
              </p>
            </CardContent>
          </Card>

          <Card data-testid="db-tables">
            <CardHeader className="pb-2">
              <CardTitle className="text-base">Tables ({d.tables.length}), largest first</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Table</TableHead>
                      <TableHead className="text-right">Rows</TableHead>
                      <TableHead className="text-right">Data</TableHead>
                      <TableHead className="text-right">Indexes</TableHead>
                      <TableHead className="text-right">Total</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {d.tables.map((t) => (
                      <TableRow key={t.name}>
                        <TableCell className="font-mono text-xs">{t.name}</TableCell>
                        <TableCell className="text-right tabular-nums">{num(t.rows)}</TableCell>
                        <TableCell className="text-right tabular-nums whitespace-nowrap">{sizeText(t.dataBytes)}</TableCell>
                        <TableCell className="text-right tabular-nums whitespace-nowrap">{sizeText(t.indexBytes)}</TableCell>
                        <TableCell className="text-right tabular-nums whitespace-nowrap font-medium">{sizeText(t.totalBytes)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
