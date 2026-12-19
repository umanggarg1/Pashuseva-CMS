import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { AREA_LABEL, type ActivityRow, activityActor, activitySummary, formatIst } from '@/lib/developer';
import ResultBadge from './ResultBadge';
import ActivityRecordLink from './ActivityRecordLink';

// Phase 36D: one line per action, newest first. Clicking a row opens its details.
export default function ActivityTable({ rows, onOpen }: { rows: ActivityRow[]; onOpen: (row: ActivityRow) => void }) {
  return (
    <div className="overflow-x-auto rounded-md border">
      <Table data-testid="activity-table">
        <TableHeader>
          <TableRow>
            <TableHead>Date & time</TableHead>
            <TableHead>Person</TableHead>
            <TableHead>Area</TableHead>
            <TableHead>What happened</TableHead>
            <TableHead>Record</TableHead>
            <TableHead>Result</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r) => {
            const actor = activityActor(r);
            const summary = activitySummary(r);
            return (
              <TableRow
                key={r.key}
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
                <TableCell className="whitespace-nowrap">{formatIst(r.createdAt)}</TableCell>
                <TableCell>
                  <div className="font-medium">{actor.name}</div>
                  {actor.sub && <div className="text-xs text-muted-foreground">{actor.sub}</div>}
                </TableCell>
                <TableCell className="whitespace-nowrap">{AREA_LABEL[r.area]}</TableCell>
                <TableCell className="min-w-[14rem]">
                  <div>{r.what}</div>
                  {summary && <div className="text-xs text-muted-foreground">{summary}</div>}
                </TableCell>
                <TableCell>
                  <ActivityRecordLink record={r.record} />
                </TableCell>
                <TableCell>{r.result ? <ResultBadge result={r.result} /> : <ResultBadge result="SUCCESS" />}</TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}
