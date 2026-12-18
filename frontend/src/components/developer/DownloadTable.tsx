import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { type DownloadRow, downloadName, formatIst, formatRupees, roleLabel, settingsItems } from '@/lib/developer';
import ResultBadge from './ResultBadge';

// Phase 36A/36B: one line per download (orders, reports CSV, parcel summary). Clicking a row opens its full details.
export default function DownloadTable({ rows, onOpen }: { rows: DownloadRow[]; onOpen: (row: DownloadRow) => void }) {
  return (
    <div className="overflow-x-auto rounded-md border">
      <Table data-testid="download-table">
        <TableHeader>
          <TableRow>
            <TableHead>Employee</TableHead>
            <TableHead>Date & time</TableHead>
            <TableHead>Download</TableHead>
            <TableHead>Settings used</TableHead>
            <TableHead className="text-right">Rows</TableHead>
            <TableHead className="text-right">Amount</TableHead>
            <TableHead>Result</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r) => {
            const [first, ...rest] = settingsItems(r);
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
                <TableCell className="whitespace-nowrap">{downloadName(r)}</TableCell>
                <TableCell className="min-w-[14rem] text-xs">
                  {first && (
                    <div>
                      {first.label}: {first.value}
                    </div>
                  )}
                  {rest.length > 0 && (
                    <div className="text-muted-foreground">{rest.map((i) => `${i.label}: ${i.value}`).join(' · ')}</div>
                  )}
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
