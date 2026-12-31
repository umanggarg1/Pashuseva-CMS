import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Copy, RefreshCw } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import ErrorState from '@/components/ErrorState';
import { apiFetch } from '@/lib/api';
import { FRONTEND_BUILD, formatIst, shortCommit, uptimeText, type SystemInfo } from '@/lib/developer';

// Phase 36E: Developer → System Information (Admin only, read-only).
// Shows no secrets: the server never sends tokens, passwords or the database address.

type Item = { label: string; value: string; title?: string };

function sections(s: SystemInfo): { title: string; items: Item[] }[] {
  const onOff = (v: boolean) => (v ? 'ON' : 'OFF');
  return [
    {
      title: 'Website (frontend)',
      items: [
        { label: 'Commit', value: shortCommit(FRONTEND_BUILD.commit), title: FRONTEND_BUILD.commit ?? undefined },
        { label: 'Built at', value: formatIst(FRONTEND_BUILD.builtAt) },
      ],
    },
    {
      title: 'Server (backend)',
      items: [
        { label: 'Commit', value: shortCommit(s.server.commit), title: s.server.commit ?? undefined },
        ...(s.server.branch ? [{ label: 'Branch', value: s.server.branch }] : []),
        { label: 'Environment', value: s.server.environment ?? 'Unknown' },
        { label: 'Started at', value: formatIst(s.server.startedAt) },
        { label: 'Running for', value: uptimeText(s.server.uptimeSeconds) },
        { label: 'Node version', value: s.server.nodeVersion },
      ],
    },
    {
      title: 'Database',
      items: [
        { label: 'PostgreSQL version', value: s.database.version ?? 'Unknown' },
        { label: 'Response time', value: `${s.database.pingMs} ms` },
        {
          label: 'Latest database update',
          value: s.database.latestMigration?.name ?? 'None',
        },
        ...(s.database.latestMigration?.finishedAt
          ? [{ label: 'Applied at', value: formatIst(s.database.latestMigration.finishedAt) }]
          : []),
        { label: 'Database updates applied', value: String(s.database.migrations.applied) },
      ],
    },
    {
      title: 'WhatsApp',
      items: [
        { label: 'Order confirmation messages', value: onOff(s.whatsapp.orderConfirmation) },
        { label: 'Status update messages', value: onOff(s.whatsapp.statusUpdate) },
        { label: 'Sending service', value: s.whatsapp.sendingEnabled ? 'Running' : 'Not running on this server' },
      ],
    },
  ];
}

function asText(s: SystemInfo): string {
  const lines = [`PashuSeva CRM: system information (${formatIst(s.checkedAt)})`];
  for (const sec of sections(s)) {
    lines.push('', sec.title);
    for (const i of sec.items) lines.push(`  ${i.label}: ${i.title ?? i.value}`);
  }
  return lines.join('\n');
}

export default function SystemInformation() {
  const query = useQuery({
    queryKey: ['developer', 'system'],
    queryFn: () => apiFetch<SystemInfo>('/developer/system'),
  });

  if (query.isError) return <ErrorState message="Could not load the system information." onRetry={() => query.refetch()} />;
  const s = query.data;

  const copy = async () => {
    if (!s) return;
    try {
      await navigator.clipboard.writeText(asText(s));
      toast.success('System information copied');
    } catch {
      toast.error('Could not copy. Select the text instead.');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          {s ? `Checked ${formatIst(s.checkedAt)}` : 'Checking…'}
        </p>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={() => query.refetch()} disabled={query.isFetching}>
            <RefreshCw className="mr-1 h-4 w-4" />
            Refresh
          </Button>
          <Button variant="outline" size="sm" onClick={copy} disabled={!s}>
            <Copy className="mr-1 h-4 w-4" />
            Copy all
          </Button>
        </div>
      </div>
      {!s ? (
        <Skeleton className="h-64 w-full" />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {sections(s).map((sec) => (
            <Card key={sec.title} data-testid={`system-${sec.title}`}>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">{sec.title}</CardTitle>
              </CardHeader>
              <CardContent>
                <dl className="space-y-1.5 text-sm">
                  {sec.items.map((i) => (
                    <div key={i.label} className="flex flex-wrap justify-between gap-x-4">
                      <dt className="text-muted-foreground">{i.label}</dt>
                      <dd className="break-all text-right font-medium" title={i.title}>
                        {i.value}
                      </dd>
                    </div>
                  ))}
                </dl>
                {sec.title === 'WhatsApp' && (
                  <Link to="/developer/messaging" className="mt-3 inline-block text-sm text-primary hover:underline">
                    Open WhatsApp Messaging
                  </Link>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
