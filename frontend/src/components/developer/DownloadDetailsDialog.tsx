import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  type DownloadRow,
  downloadName,
  formatBytes,
  formatIst,
  formatRupees,
  roleLabel,
  settingsItems,
} from '@/lib/developer';
import ResultBadge from './ResultBadge';

// Phase 36A/36B: every recorded detail of one download.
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
  return (
    <Dialog open={!!row} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Download #{row?.id}</DialogTitle>
        </DialogHeader>
        {row && (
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
            <Item label="Download" value={downloadName(row)} />
            {settingsItems(row).map((i) => (
              <Item key={i.label} label={i.label} value={i.value} />
            ))}
            <Item label="Rows" value={row.rowCount} />
            <Item label="Total amount" value={formatRupees(row.totalAmount)} />
            {/* Not measured for Reports CSVs (made in the browser): hidden rather than "Not recorded". */}
            {row.fileSizeBytes !== null && <Item label="File size" value={formatBytes(row.fileSizeBytes)} />}
            {row.durationMs !== null && <Item label="Time taken" value={`${row.durationMs} ms`} />}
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
