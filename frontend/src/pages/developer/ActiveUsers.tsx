import { useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import ConfirmDialog from '@/components/ConfirmDialog';
import EmptyState from '@/components/EmptyState';
import ErrorState from '@/components/ErrorState';
import FilterSelect from '@/components/developer/FilterSelect';
import { apiFetch } from '@/lib/api';
import { useCurrentUser } from '@/lib/auth';
import { cn } from '@/lib/utils';
import {
  END_REASON_LABEL,
  SESSION_FILTER_OPTIONS,
  SESSION_STATUS_HINT,
  SESSION_STATUS_LABEL,
  formatIst,
  roleLabel,
  timeAgo,
  type SessionListResponse,
  type SessionRow,
  type SessionStatus,
} from '@/lib/developer';

// Phase 36F (PHASE36_TODO.md sections 15 + 18): who is signed in, on which device,
// and when they last used the CRM. Status comes only from real use (no heartbeat).
const PAGE_SIZE = 25;
const REFRESH_MS = 60 * 1000;

const STATUS_STYLE: Record<SessionStatus, string> = {
  ACTIVE: 'bg-green-100 text-green-800 border-green-200',
  IDLE: 'bg-amber-100 text-amber-800 border-amber-200',
  OFFLINE: 'bg-muted text-muted-foreground',
  ENDED: 'bg-muted text-muted-foreground line-through',
};

function StatusBadge({ status }: { status: SessionStatus }) {
  return (
    <span
      className={cn('inline-block rounded border px-2 py-0.5 text-xs font-medium', STATUS_STYLE[status])}
      title={SESSION_STATUS_HINT[status]}
      data-testid="session-status"
    >
      {SESSION_STATUS_LABEL[status]}
    </span>
  );
}

export default function ActiveUsers() {
  const queryClient = useQueryClient();
  const me = useCurrentUser();
  const [status, setStatus] = useState('SIGNED_IN');
  const [userId, setUserId] = useState('all');
  const [page, setPage] = useState(1);

  const params = new URLSearchParams({ status, page: String(page), pageSize: String(PAGE_SIZE) });
  if (userId !== 'all') params.set('userId', userId);

  const people = useQuery({
    queryKey: ['developer', 'session-people'],
    queryFn: () => apiFetch<{ data: { id: number; name: string; role: string | null }[] }>('/developer/sessions/people'),
  });
  const query = useQuery({
    queryKey: ['developer', 'sessions', params.toString()],
    queryFn: () => apiFetch<SessionListResponse>(`/developer/sessions?${params.toString()}`),
    placeholderData: keepPreviousData,
    // Only while this page is open; TanStack Query pauses it while the tab is hidden.
    refetchInterval: REFRESH_MS,
    refetchIntervalInBackground: false,
  });

  const done = (msg: string) => {
    toast.success(msg);
    queryClient.invalidateQueries({ queryKey: ['developer', 'sessions'] });
    queryClient.invalidateQueries({ queryKey: ['developer', 'overview'] });
  };
  const failed = (err: unknown) => toast.error(err instanceof Error ? err.message : 'Could not sign out');

  const revokeOne = useMutation({
    mutationFn: (row: SessionRow) => apiFetch(`/developer/sessions/${encodeURIComponent(row.id)}/revoke`, { method: 'POST' }),
    onSuccess: (_d, row) => done(`${row.name} is signed out on that device.`),
    onError: failed,
  });
  const revokeAll = useMutation({
    mutationFn: (row: SessionRow) =>
      apiFetch<{ devicesSignedOut: number }>(`/developer/users/${row.userId}/revoke-sessions`, { method: 'POST' }),
    onSuccess: (d, row) =>
      done(
        row.userId === me.data?.id
          ? `Your other devices are signed out (${d.devicesSignedOut}).`
          : `${row.name} is signed out on all devices (${d.devicesSignedOut}).`
      ),
    onError: failed,
  });
  const pending = revokeOne.isPending || revokeAll.isPending;

  const setFilter = (set: (v: string) => void) => (v: string) => {
    set(v);
    setPage(1);
  };
  const totalPages = query.data ? Math.max(1, Math.ceil(query.data.total / PAGE_SIZE)) : 1;

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Everyone signed in, by device (all tabs of one browser are one device). Active: used in the last 5 minutes;
        Idle: 5–30 minutes ago; Offline: over 30 minutes ago and still signed in. A device that is signed out goes to
        the sign-in page on its next click; anything typed and not saved is lost.
      </p>

      <div className="flex flex-wrap items-end gap-3">
        <div className="grid flex-1 gap-3 sm:grid-cols-2">
          <FilterSelect id="sess-status" label="Status" value={status} onChange={setFilter(setStatus)} options={SESSION_FILTER_OPTIONS} />
          <FilterSelect
            id="sess-person"
            label="Person"
            value={userId}
            onChange={setFilter(setUserId)}
            options={[
              { value: 'all', label: 'Everyone' },
              ...(people.data?.data ?? []).map((p) => ({ value: String(p.id), label: `${p.name} (${roleLabel(p.role)})` })),
            ]}
          />
        </div>
        <Button variant="outline" size="sm" onClick={() => query.refetch()} disabled={query.isFetching}>
          {query.isFetching ? 'Refreshing…' : 'Refresh'}
        </Button>
      </div>

      {query.isError ? (
        <ErrorState message="Could not load Active Users." onRetry={() => query.refetch()} />
      ) : !query.data ? (
        <Skeleton className="h-48 w-full" />
      ) : query.data.data.length === 0 ? (
        <EmptyState message="No sign-ins match these filters." />
      ) : (
        <div className={cn('space-y-3', query.isFetching && 'opacity-70')}>
          <div className="overflow-x-auto rounded-md border">
            <Table data-testid="sessions-table">
              <TableHeader>
                <TableRow>
                  <TableHead>Employee</TableHead>
                  <TableHead>Device</TableHead>
                  <TableHead>IP address</TableHead>
                  <TableHead>Signed in</TableHead>
                  <TableHead>Last activity</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {query.data.data.map((r) => {
                  const own = r.userId === me.data?.id;
                  return (
                    <TableRow key={r.id} data-testid="session-row" data-session-current={r.current ? 'true' : 'false'}>
                      <TableCell>
                        <div className="font-medium">{r.name}</div>
                        <div className="text-xs text-muted-foreground">
                          {roleLabel(r.role)}
                          {r.userDeleted && ' · deleted account'}
                        </div>
                      </TableCell>
                      <TableCell>
                        <div>{r.device ?? 'Unknown device'}</div>
                        {r.current && (
                          <div className="text-xs font-medium text-primary" data-testid="this-device">
                            This device (you)
                          </div>
                        )}
                      </TableCell>
                      <TableCell className="font-mono text-xs">
                        {r.ip ?? '—'}
                        {r.lastIp && <div className="text-muted-foreground">now {r.lastIp}</div>}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-sm">
                        {formatIst(r.signedInAt)}
                        {r.beforeTracking && (
                          <div className="text-xs text-muted-foreground">Signed in before tracking started</div>
                        )}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-sm" title={formatIst(r.lastSeenAt)}>
                        {timeAgo(r.lastSeenAt)}
                      </TableCell>
                      <TableCell>
                        <StatusBadge status={r.status} />
                        {r.status === 'ENDED' && r.endReason && (
                          <div className="mt-1 text-xs text-muted-foreground">
                            {END_REASON_LABEL[r.endReason]}
                            {r.endedByName && r.endReason === 'ADMIN' && ` (${r.endedByName})`}
                            {r.endedAt && <> · {formatIst(r.endedAt)}</>}
                          </div>
                        )}
                      </TableCell>
                      <TableCell className="text-right">
                        {r.status !== 'ENDED' && !r.current && (
                          <div className="flex flex-wrap justify-end gap-2">
                            <ConfirmDialog
                              trigger={
                                <Button size="sm" variant="outline" disabled={pending}>
                                  Sign out this device
                                </Button>
                              }
                              title={`Sign out ${r.name} on this device?`}
                              description={`${r.device ?? 'This device'} will go to the sign-in page on its next click. Anything typed there and not saved is lost.`}
                              confirmLabel="Sign out this device"
                              isPending={pending}
                              onConfirm={() => revokeOne.mutate(r)}
                            />
                            <ConfirmDialog
                              trigger={
                                <Button size="sm" variant="outline" disabled={pending}>
                                  {own ? 'Sign out my other devices' : 'Sign out all devices'}
                                </Button>
                              }
                              title={own ? 'Sign out your other devices?' : `Sign out ${r.name} on all devices?`}
                              description={
                                own
                                  ? 'Every other device signed in to your account goes to the sign-in page on its next click. This device stays signed in.'
                                  : `Every device ${r.name} is signed in on goes to the sign-in page on its next click. They can sign in again with their password.`
                              }
                              confirmLabel={own ? 'Sign out other devices' : 'Sign out all devices'}
                              isPending={pending}
                              onConfirm={() => revokeAll.mutate(r)}
                            />
                          </div>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
          <div className="flex items-center justify-between text-sm text-muted-foreground">
            <span>
              Page {query.data.page} of {totalPages} · {query.data.total} devices
            </span>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>
                Previous
              </Button>
              <Button variant="outline" size="sm" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>
                Next
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
