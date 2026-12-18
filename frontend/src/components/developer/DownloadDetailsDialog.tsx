import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  type DownloadRow,
  dateRangeText,
  filterText,
  formatBytes,
  formatIst,
  formatRupees,
  FORMAT_LABEL,
  roleLabel,
  SCOPE_LABEL,
} from '@/lib/developer';
import ResultBadge from './ResultBadge';

// Phase 36A: every recorded detail of one order download.
function Item({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[9rem_1fr] gap-2 py-1.5 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words">{value ?? <span className="text-muted-foreground">Not recorded</span>}</dd>
    </div>
  );
}

export default function DownloadDetailsDialog({
  row,
  onOpenChange,
}: {
  row: DownloadRow | null;
  onOpenChange: (open: boolean) => void;
}) {
  const f = row ? filterText(row.filters) : null;
  return (
    <Dialog open={!!row} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Order download #{row?.id}</DialogTitle>
        </DialogHeader>
        {row && f && (
          <dl className="divide-y" data-testid="download-details">
            <Item
              label="Employee"
              value={
                <>
                  {row.actorName ?? 'Unknown'} <span className="text-muted-foreground">({roleLabel(row.actorRole)} at the time)</span>
                  {row.currentName && row.currentName !== row.actorName && (
                    <span className="block text-xs text-muted-foreground">Now named: {row.currentName}</span>
                  )}
                </>
              }
            />
            <Item label="Date & time" value={formatIst(row.createdAt)} />
            <Item label="Outcome" value={row.result && <ResultBadge result={row.result} />} />
            {row.error && <Item label="Error" value={row.error} />}
            <Item label="File type" value={row.format && FORMAT_LABEL[row.format]} />
            <Item label="Order date range" value={dateRangeText(row.filters)} />
            <Item label="Payment" value={f.payment} />
            <Item label="District" value={f.district} />
            <Item label="Delivery" value={f.delivery} />
            <Item label="Data scope" value={row.dataScope && SCOPE_LABEL[row.dataScope]} />
            <Item label="Rows" value={row.rowCount} />
            <Item label="Total amount" value={formatRupees(row.totalAmount)} />
            <Item label="File size" value={formatBytes(row.fileSizeBytes)} />
            <Item label="Time taken" value={row.durationMs !== null ? `${row.durationMs} ms` : null} />
            <Item label="IP address" value={row.ip} />
            {row.forwardedFor && <Item label="Proxy chain" value={<span className="font-mono text-xs">{row.forwardedFor}</span>} />}
            <Item label="Device" value={row.device} />
            <Item label="Browser details" value={row.userAgent && <span className="font-mono text-xs">{row.userAgent}</span>} />
          </dl>
        )}
      </DialogContent>
    </Dialog>
  );
}
