import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { AREA_LABEL, type ActivityRow, activityActor, activityDetailItems, formatIst, roleLabel } from '@/lib/developer';
import ResultBadge from './ResultBadge';
import ActivityRecordLink from './ActivityRecordLink';

// Phase 36D: everything stored about one action.
function Item({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[9rem_1fr] gap-2 py-1.5 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words">{value ?? <span className="text-muted-foreground">Not recorded</span>}</dd>
    </div>
  );
}

export default function ActivityDetailsDialog({
  row,
  onOpenChange,
}: {
  row: ActivityRow | null;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={!!row} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{row?.what ?? 'Activity'}</DialogTitle>
        </DialogHeader>
        {row && (
          <dl className="divide-y" data-testid="activity-details">
            <Item label="Date & time" value={formatIst(row.createdAt)} />
            <Item
              label="Person"
              value={
                row.actorName ? (
                  <>
                    {row.actorName}
                    {row.actorRole && (
                      <span className="text-muted-foreground">
                        {' '}
                        ({roleLabel(row.actorRole)} {row.actorAtTheTime ? 'at the time' : 'now; the role at the time was not recorded'})
                      </span>
                    )}
                    {row.actorDeleted && <span className="block text-xs text-muted-foreground">Deleted account</span>}
                  </>
                ) : (
                  <span className="text-muted-foreground">
                    {activityActor(row).name}
                    {activityActor(row).sub && <span className="block text-xs">{activityActor(row).sub}</span>}
                  </span>
                )
              }
            />
            <Item label="Area" value={AREA_LABEL[row.area]} />
            <Item label="Outcome" value={<ResultBadge result={row.result ?? 'SUCCESS'} />} />
            <Item label="Record" value={<ActivityRecordLink record={row.record} />} />
            {activityDetailItems(row).map((i) => (
              <Item key={i.label} label={i.label} value={i.value} />
            ))}
            {row.detailsHidden && (
              <Item
                label="Note"
                value={
                  <span className="text-muted-foreground">
                    This customer was permanently deleted, so their personal details are not shown.
                  </span>
                }
              />
            )}
            {row.ip && <Item label="IP address" value={row.ip} />}
            {row.device && <Item label="Device" value={row.device} />}
          </dl>
        )}
      </DialogContent>
    </Dialog>
  );
}
