import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Download } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import EmptyState from '@/components/EmptyState';
import ErrorState from '@/components/ErrorState';
import FilterSelect from '@/components/developer/FilterSelect';
import ActivityTable from '@/components/developer/ActivityTable';
import ActivityDetailsDialog from '@/components/developer/ActivityDetailsDialog';
import { apiFetch, apiUrl, ApiError } from '@/lib/api';
import { cn } from '@/lib/utils';
import {
  AREA_LABEL,
  DATE_PRESETS,
  presetRange,
  roleLabel,
  type ActivityArea,
  type ActivityListResponse,
  type ActivityRow,
  type DatePreset,
} from '@/lib/developer';

// Phase 36D (PHASE36_TODO.md section 13): what each staff member did, in time
// order, from the records the CRM already keeps (orders, customers, products,
// downloads, sign-ins and account changes, Trash, WhatsApp admin). Read-only.
const PAGE_SIZE = 25;
const EXPORT_LIMIT = 10_000;

interface Filters {
  area: string;
  result: string;
}

export default function EmployeeActivity() {
  const [searchParams, setSearchParams] = useSearchParams();
  const userId = searchParams.get('userId') ?? 'all';
  const [preset, setPreset] = useState<DatePreset>('last30Days');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [filters, setFilters] = useState<Filters>({ area: 'all', result: 'all' });
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<ActivityRow | null>(null);
  const [exporting, setExporting] = useState(false);

  const range = presetRange(preset, customFrom, customTo);
  const filterParams = new URLSearchParams();
  if (range.from) filterParams.set('from', range.from);
  if (range.to) filterParams.set('to', range.to);
  if (userId !== 'all') filterParams.set('userId', userId);
  if (filters.area !== 'all') filterParams.set('area', filters.area);
  if (filters.result !== 'all') filterParams.set('result', filters.result);
  const params = new URLSearchParams(filterParams);
  params.set('page', String(page));
  params.set('pageSize', String(PAGE_SIZE));

  const people = useQuery({
    queryKey: ['developer', 'security-people'],
    queryFn: () =>
      apiFetch<{ data: { id: number; name: string; role: string | null; deleted: boolean }[] }>(
        '/developer/security/people'
      ),
  });
  const query = useQuery({
    queryKey: ['developer', 'activity', params.toString()],
    queryFn: () => apiFetch<ActivityListResponse>(`/developer/activity?${params.toString()}`),
    placeholderData: keepPreviousData,
  });

  const setFilter = (key: keyof Filters) => (v: string) => {
    setFilters((f) => ({ ...f, [key]: v }));
    setPage(1);
  };
  const setPerson = (v: string) => {
    const next = new URLSearchParams(searchParams);
    if (v === 'all') next.delete('userId');
    else next.set('userId', v);
    setSearchParams(next, { replace: true });
    setPage(1);
  };
  const totalPages = query.data ? Math.max(1, Math.ceil(query.data.total / PAGE_SIZE)) : 1;

  async function exportCsv() {
    setExporting(true);
    try {
      const res = await fetch(apiUrl(`/developer/activity/export?${filterParams.toString()}`), { credentials: 'include' });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        throw new ApiError(res.status, body?.error ?? res.statusText);
      }
      const total = Number(res.headers.get('X-Total-Count') ?? '0');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'activity-log.csv';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      if (total > EXPORT_LIMIT) {
        toast.warning(`${total.toLocaleString('en-IN')} rows match; the file has the newest 10,000. Narrow the dates for the rest.`);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not export the activity log.');
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        What each person did, newest first, from the records the CRM already keeps. Roles marked “current” were not
        recorded at the time.
      </p>
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Date range">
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
        <Button
          size="sm"
          variant="outline"
          className="ml-auto"
          disabled={exporting || !query.data || query.data.total === 0}
          onClick={exportCsv}
        >
          <Download className="mr-1 h-4 w-4" />
          {exporting ? 'Exporting…' : 'Export CSV'}
        </Button>
      </div>
      {preset === 'custom' && (
        <div className="flex flex-wrap gap-3">
          <div className="space-y-1">
            <Label htmlFor="act-from">From</Label>
            <Input
              id="act-from"
              type="date"
              value={customFrom}
              onChange={(e) => {
                setCustomFrom(e.target.value);
                setPage(1);
              }}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="act-to">To</Label>
            <Input
              id="act-to"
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
          id="act-person"
          label="Person"
          value={userId}
          onChange={setPerson}
          options={[
            { value: 'all', label: 'Everyone' },
            ...(people.data?.data ?? []).map((p) => ({
              value: String(p.id),
              label: `${p.name} (${roleLabel(p.role)})${p.deleted ? ' · deleted' : ''}`,
            })),
          ]}
        />
        <FilterSelect
          id="act-area"
          label="Area"
          value={filters.area}
          onChange={setFilter('area')}
          options={[
            { value: 'all', label: 'All areas' },
            ...(Object.keys(AREA_LABEL) as ActivityArea[]).map((a) => ({ value: a, label: AREA_LABEL[a] })),
          ]}
        />
        <FilterSelect
          id="act-result"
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
        <ErrorState message="Could not load the activity." onRetry={() => query.refetch()} />
      ) : !query.data ? (
        <Skeleton className="h-48 w-full" />
      ) : query.data.data.length === 0 ? (
        <EmptyState message="No activity matches these filters." />
      ) : (
        <div className={cn('space-y-3', query.isFetching && 'opacity-70')}>
          <ActivityTable rows={query.data.data} onOpen={setOpen} />
          <div className="flex items-center justify-between text-sm text-muted-foreground">
            <span>
              Page {query.data.page} of {totalPages} · {query.data.total.toLocaleString('en-IN')} actions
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
      <ActivityDetailsDialog row={open} onOpenChange={(o) => !o && setOpen(null)} />
    </div>
  );
}
