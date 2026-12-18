import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import {
  type DownloadRow,
  dateRangeText,
  filterText,
  formatIst,
  formatRupees,
  FORMAT_LABEL,
  roleLabel,
  SCOPE_LABEL,
} from '@/lib/developer';
import ResultBadge from './ResultBadge';

// Phase 36A: one line per order download. Clicking a row opens its full details.
export default function DownloadTable({ rows, onOpen }: { rows: DownloadRow[]; onOpen: (row: DownloadRow) => void }) {
  return (
    <div className="overflow-x-auto rounded-md border">
      <Table data-testid="download-table">
        <TableHeader>
          <TableRow>
            <TableHead>Employee</TableHead>
            <TableHead>Date & time</TableHead>
            <TableHead>File</TableHead>
            <TableHead>Settings used</TableHead>
            <TableHead className="text-right">Rows</TableHead>
            <TableHead className="text-right">Amount</TableHead>
            <TableHead>Result</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r) => {
            const f = filterText(r.filters);
            return (
              <TableRow
                key={r.id}
                className="cursor-pointer"
                tabIndex={0}
                onClick={() => onOpen(r)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onOpen(r);
                  }
                }}
              >
                <TableCell>
                  <div className="font-medium">{r.actorName ?? 'Unknown'}</div>
                  <div className="text-xs text-muted-foreground">{roleLabel(r.actorRole)}</div>
                </TableCell>
                <TableCell className="whitespace-nowrap">{formatIst(r.createdAt)}</TableCell>
                <TableCell>{r.format ? FORMAT_LABEL[r.format] : '—'}</TableCell>
                <TableCell className="min-w-[14rem] text-xs">
                  <div>Date: {dateRangeText(r.filters)}</div>
                  <div className="text-muted-foreground">
                    Payment: {f.payment} · District: {f.district} · Delivery: {f.delivery} · Scope:{' '}
                    {r.dataScope ? SCOPE_LABEL[r.dataScope] : '—'}
                  </div>
                </TableCell>
                <TableCell className="text-right">{r.rowCount ?? '—'}</TableCell>
                <TableCell className="whitespace-nowrap text-right">{formatRupees(r.totalAmount) ?? '—'}</TableCell>
                <TableCell>{r.result ? <ResultBadge result={r.result} /> : '—'}</TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}
