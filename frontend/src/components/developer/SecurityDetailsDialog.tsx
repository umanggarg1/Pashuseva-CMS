import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { type SecurityRow, REASON_LABEL, eventName, formatIst, roleLabel, securityDetailItems } from '@/lib/developer';
import ResultBadge from './ResultBadge';

// Phase 36C: every recorded detail of one security event. Passwords and reset
// links are never recorded, so they can never be shown here.
function Item({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[9rem_1fr] gap-2 py-1.5 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words">{value ?? <span className="text-muted-foreground">Not recorded</span>}</dd>
    </div>
  );
}

export default function SecurityDetailsDialog({
  row,
  onOpenChange,
}: {
  row: SecurityRow | null;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={!!row} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Security event #{row?.id}</DialogTitle>
        </DialogHeader>
        {row && (
          <dl className="divide-y" data-testid="security-details">
            <Item label="Event" value={eventName(row)} />
            <Item label="Date & time" value={formatIst(row.createdAt)} />
            <Item label="Outcome" value={row.result && <ResultBadge result={row.result} />} />
            {row.reason && <Item label="Reason" value={REASON_LABEL[row.reason] ?? row.reason} />}
            {row.error && <Item label="Server message" value={row.error} />}
            <Item
              label="Done by"
              value={
                row.actorName ? (
                  <>
                    {row.actorName}{' '}
                    {/* Rows before 36C did not record the role. */}
                    {row.actorRole && <span className="text-muted-foreground">({roleLabel(row.actorRole)} at the time)</span>}
                    {row.currentName && row.currentName !== row.actorName && (
                      <span className="block text-xs text-muted-foreground">Now named: {row.currentName}</span>
                    )}
                  </>
                ) : (
                  <span className="text-muted-foreground">
                    {row.beforeHistory ? 'Automatic (Trash period ended)' : 'Not signed in'}
                  </span>
                )
              }
            />
            {row.email && <Item label="Email typed" value={row.email} />}
            {row.targetName && (
              <Item
                label="Account"
                value={
                  <>
                    {row.targetName}
                    {row.targetRole && <span className="text-muted-foreground"> ({roleLabel(row.targetRole)})</span>}
                    {row.targetEmail && row.targetEmail !== row.targetName && (
                      <span className="block text-xs text-muted-foreground">{row.targetEmail}</span>
                    )}
                    {row.targetDeleted && <span className="block text-xs text-muted-foreground">Deleted account</span>}
                  </>
                }
              />
            )}
            {securityDetailItems(row).map((i) => (
              <Item key={i.label} label={i.label} value={i.value} />
            ))}
            {row.beforeHistory ? (
              <Item
                label="Note"
                value={<span className="text-muted-foreground">Recorded before Phase 36C: no IP address or device.</span>}
              />
            ) : (
              <>
                <Item label="IP address" value={row.ip} />
                {row.forwardedFor && <Item label="Proxy chain" value={<span className="font-mono text-xs">{row.forwardedFor}</span>} />}
                <Item label="Device" value={row.device} />
                <Item label="Browser details" value={row.userAgent && <span className="font-mono text-xs">{row.userAgent}</span>} />
              </>
            )}
          </dl>
        )}
      </DialogContent>
    </Dialog>
  );
}
