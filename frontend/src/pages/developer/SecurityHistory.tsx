import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import EmptyState from '@/components/EmptyState';
import ErrorState from '@/components/ErrorState';
import FilterSelect from '@/components/developer/FilterSelect';
import SecurityTable from '@/components/developer/SecurityTable';
import SecurityDetailsDialog from '@/components/developer/SecurityDetailsDialog';
import { apiFetch } from '@/lib/api';
import { cn } from '@/lib/utils';
import {
  DATE_PRESETS,
  EVENT_FILTER_OPTIONS,
  presetRange,
  roleLabel,
  type DatePreset,
  type SecurityListResponse,
  type SecurityRow,
} from '@/lib/developer';

// Phase 36C (PHASE36_TODO.md section 8): sign-ins (worked or not), password
// changes and resets, and every account / role / permission change. Read-only.
const PAGE_SIZE = 25;

interface Filters {
  userId: string;
  event: string;
  result: string;
}
const NO_FILTERS: Filters = { userId: 'all', event: 'all', result: 'all' };

export default function SecurityHistory() {
  const [preset, setPreset] = useState<DatePreset>('last7Days');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<SecurityRow | null>(null);

  const range = presetRange(preset, customFrom, customTo);
  const params = new URLSearchParams({ page: String(page), pageSize: String(PAGE_SIZE) });
  if (range.from) params.set('from', range.from);
  if (range.to) params.set('to', range.to);
  if (filters.userId !== 'all') params.set('userId', filters.userId);
  if (filters.event !== 'all') params.set('event', filters.event);
  if (filters.result !== 'all') params.set('result', filters.result);

  const people = useQuery({
    queryKey: ['developer', 'security-people'],
    queryFn: () =>
      apiFetch<{ data: { id: number; name: string; role: string | null; deleted: boolean }[] }>(
        '/developer/security/people'
      ),
  });
  const query = useQuery({
    queryKey: ['developer', 'security', params.toString()],
    queryFn: () => apiFetch<SecurityListResponse>(`/developer/security?${params.toString()}`),
    placeholderData: keepPreviousData,
  });

  const setFilter = (key: keyof Filters) => (v: string) => {
    setFilters((f) => ({ ...f, [key]: v }));
    setPage(1);
  };
  const totalPages = query.data ? Math.max(1, Math.ceil(query.data.total / PAGE_SIZE)) : 1;

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Sign-ins, password changes and every change to an account, role or permission. Passwords and reset links are
        never recorded.
      </p>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Date range">
        {DATE_PRESETS.map((p) => (
          <Button
            key={p.value}
            size="sm"
            variant={preset === p.value ? 'default' : 'outline'}
            onClick={() => {
              setPreset(p.value);
              setPage(1);
            }}
          >
            {p.label}
          </Button>
        ))}
      </div>
      {preset === 'custom' && (
        <div className="flex flex-wrap gap-3">
          <div className="space-y-1">
            <Label htmlFor="sec-from">From</Label>
            <Input
              id="sec-from"
              type="date"
              value={customFrom}
              onChange={(e) => {
                setCustomFrom(e.target.value);
                setPage(1);
              }}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="sec-to">To</Label>
            <Input
              id="sec-to"
              type="date"
              value={customTo}
              onChange={(e) => {
                setCustomTo(e.target.value);
                setPage(1);
              }}
            />
          </div>
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-3">
        <FilterSelect
          id="sec-person"
          label="Person"
          value={filters.userId}
          onChange={setFilter('userId')}
          options={[
            { value: 'all', label: 'Everyone' },
            ...(people.data?.data ?? []).map((p) => ({
              value: String(p.id),
              label: `${p.name} (${roleLabel(p.role)})${p.deleted ? ' · deleted' : ''}`,
            })),
          ]}
        />
        <FilterSelect id="sec-event" label="Event" value={filters.event} onChange={setFilter('event')} options={EVENT_FILTER_OPTIONS} />
        <FilterSelect
          id="sec-result"
          label="Result"
          value={filters.result}
          onChange={setFilter('result')}
          options={[
            { value: 'all', label: 'All results' },
            { value: 'SUCCESS', label: 'Success' },
            { value: 'FAILED', label: 'Failed' },
            { value: 'DENIED', label: 'Denied' },
          ]}
        />
      </div>

      {query.isError ? (
        <ErrorState message="Could not load the security history." onRetry={() => query.refetch()} />
      ) : !query.data ? (
        <Skeleton className="h-48 w-full" />
      ) : query.data.data.length === 0 ? (
        <EmptyState message="No security events match these filters." />
      ) : (
        <div className={cn('space-y-3', query.isFetching && 'opacity-70')}>
          <SecurityTable rows={query.data.data} onOpen={setOpen} />
          <div className="flex items-center justify-between text-sm text-muted-foreground">
            <span>
              Page {query.data.page} of {totalPages} · {query.data.total} events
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
      <SecurityDetailsDialog row={open} onOpenChange={(o) => !o && setOpen(null)} />
    </div>
  );
}
