import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import EmptyState from '@/components/EmptyState';
import ErrorState from '@/components/ErrorState';
import DownloadTable from '@/components/developer/DownloadTable';
import DownloadDetailsDialog from '@/components/developer/DownloadDetailsDialog';
import { apiFetch } from '@/lib/api';
import type { DeveloperOverview as Overview, DownloadRow } from '@/lib/developer';

function Stat({ label, value, hint }: { label: string; value: number | undefined; hint: string }) {
  return (
    <Card>
      <CardHeader className="pb-1">
        <CardTitle className="text-sm font-medium text-muted-foreground">{label}</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="text-2xl font-semibold">{value ?? <Skeleton className="h-8 w-12" />}</div>
        <p className="text-xs text-muted-foreground">{hint}</p>
      </CardContent>
    </Card>
  );
}

export default function DeveloperOverview() {
  const [open, setOpen] = useState<DownloadRow | null>(null);
  const query = useQuery({
    queryKey: ['developer', 'overview'],
    queryFn: () => apiFetch<Overview>('/developer/overview'),
  });

  if (query.isError) return <ErrorState message="Could not load the Developer overview." onRetry={() => query.refetch()} />;
  const d = query.data;

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <Stat label="Downloads today" value={d?.downloads.today} hint="Successful downloads of orders, reports and parcel summaries (IST)" />
        <Stat label="Downloads, last 7 days" value={d?.downloads.last7Days} hint="Successful, including today" />
        <Stat label="Failed or denied, last 7 days" value={d?.downloads.failedOrDenied7Days} hint="Errors and attempts without permission" />
      </div>
      {/* Phase 36C */}
      <div className="grid gap-3 sm:grid-cols-3">
        <Stat label="Sign-ins today" value={d?.security.loginsToday} hint="Successful sign-ins (IST)" />
        <Stat label="Failed sign-ins, last 7 days" value={d?.security.failedLogins7Days} hint="Wrong password, unknown email or blocked account" />
        <Stat label="Account changes, last 7 days" value={d?.security.accountChanges7Days} hint="Created, approved, suspended, role or permission changes" />
      </div>
      {/* Phase 36F */}
      <div className="grid gap-3 sm:grid-cols-3">
        <Stat label="Active now" value={d?.sessions.activeNow} hint="People who used the CRM in the last 5 minutes" />
      </div>
      <div className="flex justify-end gap-4">
        <Link to="/developer/active-users" className="text-sm text-primary hover:underline">
          Active Users
        </Link>
        <Link to="/developer/security" className="text-sm text-primary hover:underline">
          Security & Login history
        </Link>
      </div>
      <div className="flex items-center justify-between">
        <h2 className="text-base font-semibold">Latest downloads</h2>
        <Link to="/developer/downloads" className="text-sm text-primary hover:underline">
          Full Download History
        </Link>
      </div>
      {!d ? (
        <Skeleton className="h-40 w-full" />
      ) : d.recent.length === 0 ? (
        <EmptyState message="No downloads recorded yet. Order downloads are recorded since Phase 36A; report CSVs and parcel summaries since 36B." />
      ) : (
        <DownloadTable rows={d.recent} onOpen={setOpen} />
      )}
      <DownloadDetailsDialog row={open} onOpenChange={(o) => !o && setOpen(null)} />
    </div>
  );
}
