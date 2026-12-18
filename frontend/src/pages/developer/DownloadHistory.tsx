import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import EmptyState from '@/components/EmptyState';
import ErrorState from '@/components/ErrorState';
import DownloadTable from '@/components/developer/DownloadTable';
import DownloadDetailsDialog from '@/components/developer/DownloadDetailsDialog';
import { apiFetch } from '@/lib/api';
import { cn } from '@/lib/utils';
import {
  DATE_PRESETS,
  presetRange,
  roleLabel,
  SOURCE_LABEL,
  type DatePreset,
  type DownloadSource,
  type DownloadListResponse,
  type DownloadRow,
} from '@/lib/developer';

// Phase 36A/36B (PHASE36_TODO.md section 2): who downloaded order data, reports
// and parcel summaries, when, and with which settings. Read-only; filters, pagination, and a details view.
const PAGE_SIZE = 25;

interface Filters {
  userId: string;
  source: string;
  format: string;
  scope: string;
  result: string;
}
const NO_FILTERS: Filters = { userId: 'all', source: 'all', format: 'all', scope: 'all', result: 'all' };

function FilterSelect({
  id,
  label,
  value,
  onChange,
  options,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
}) {
  return (
    <div className="space-y-1">
      <Label htmlFor={id}>{label}</Label>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger id={id} className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((o) => (
            <SelectItem key={o.value} value={o.value}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

export default function DownloadHistory() {
  const [preset, setPreset] = useState<DatePreset>('last7Days');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<DownloadRow | null>(null);

  const range = presetRange(preset, customFrom, customTo);
  const params = new URLSearchParams({ page: String(page), pageSize: String(PAGE_SIZE) });
  if (range.from) params.set('from', range.from);
  if (range.to) params.set('to', range.to);
  if (filters.userId !== 'all') params.set('userId', filters.userId);
  if (filters.source !== 'all') params.set('source', filters.source);
  if (filters.format !== 'all') params.set('format', filters.format);
  if (filters.scope !== 'all') params.set('scope', filters.scope);
  if (filters.result !== 'all') params.set('result', filters.result);

  const employees = useQuery({
    queryKey: ['developer', 'download-employees'],
    queryFn: () =>
      apiFetch<{ data: { id: number; name: string; role: string | null }[] }>('/developer/downloads/employees'),
  });
  const query = useQuery({
    queryKey: ['developer', 'downloads', params.toString()],
    queryFn: () => apiFetch<DownloadListResponse>(`/developer/downloads?${params.toString()}`),
    placeholderData: keepPreviousData,
  });

  const setFilter = (key: keyof Filters) => (v: string) => {
    setFilters((f) => ({ ...f, [key]: v }));
    setPage(1);
  };
  const totalPages = query.data ? Math.max(1, Math.ceil(query.data.total / PAGE_SIZE)) : 1;

  return (
    <div className="space-y-4">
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
            <Label htmlFor="dl-from">From</Label>
            <Input
              id="dl-from"
              type="date"
              value={customFrom}
              onChange={(e) => {
                setCustomFrom(e.target.value);
                setPage(1);
              }}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="dl-to">To</Label>
            <Input
              id="dl-to"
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

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <FilterSelect
          id="dl-employee"
          label="Employee"
          value={filters.userId}
          onChange={setFilter('userId')}
          options={[
            { value: 'all', label: 'All employees' },
            ...(employees.data?.data ?? []).map((e) => ({
              value: String(e.id),
              label: `${e.name} (${roleLabel(e.role)})`,
            })),
          ]}
        />
        <FilterSelect
          id="dl-source"
          label="Download type"
          value={filters.source}
          onChange={setFilter('source')}
          options={[
            { value: 'all', label: 'All types' },
            ...(Object.keys(SOURCE_LABEL) as DownloadSource[]).map((k) => ({ value: k, label: SOURCE_LABEL[k] })),
          ]}
        />
        <FilterSelect
          id="dl-format"
          label="File format"
          value={filters.format}
          onChange={setFilter('format')}
          options={[
            { value: 'all', label: 'All formats' },
            { value: 'EXCEL', label: 'Excel' },
            { value: 'PDF', label: 'PDF' },
            { value: 'CSV', label: 'CSV' },
          ]}
        />
        <FilterSelect
          id="dl-scope"
          label="Data scope"
          value={filters.scope}
          onChange={setFilter('scope')}
          options={[
            { value: 'all', label: 'Any scope' },
            { value: 'ALL', label: 'All' },
            { value: 'TEAM', label: 'Team' },
            { value: 'OWN', label: 'Own' },
          ]}
        />
        <FilterSelect
          id="dl-result"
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
        <ErrorState message="Could not load the download history." onRetry={() => query.refetch()} />
      ) : !query.data ? (
        <Skeleton className="h-48 w-full" />
      ) : query.data.data.length === 0 ? (
        <EmptyState message="No downloads match these filters." />
      ) : (
        <div className={cn('space-y-3', query.isFetching && 'opacity-70')}>
          <DownloadTable rows={query.data.data} onOpen={setOpen} />
          <div className="flex items-center justify-between text-sm text-muted-foreground">
            <span>
              Page {query.data.page} of {totalPages} · {query.data.total} downloads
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
      <DownloadDetailsDialog row={open} onOpenChange={(o) => !o && setOpen(null)} />
    </div>
  );
}
