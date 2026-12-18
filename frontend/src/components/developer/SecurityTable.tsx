import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { type SecurityRow, actorText, eventName, formatIst, securitySummary } from '@/lib/developer';
import ResultBadge from './ResultBadge';

// Phase 36C: one line per sign-in, password event or account change. Clicking a
// row opens its full details.
export default function SecurityTable({ rows, onOpen }: { rows: SecurityRow[]; onOpen: (row: SecurityRow) => void }) {
  return (
    <div className="overflow-x-auto rounded-md border">
      <Table data-testid="security-table">
        <TableHeader>
          <TableRow>
            <TableHead>Date & time</TableHead>
            <TableHead>Event</TableHead>
            <TableHead>Done by</TableHead>
            <TableHead>Account</TableHead>
            <TableHead>Details</TableHead>
            <TableHead>Result</TableHead>
            <TableHead className="whitespace-nowrap">IP address</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r) => {
            const actor = actorText(r);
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
                <TableCell className="whitespace-nowrap">{formatIst(r.createdAt)}</TableCell>
                <TableCell className="whitespace-nowrap">{eventName(r)}</TableCell>
                <TableCell>
                  <div className="font-medium">{actor.name}</div>
                  <div className="text-xs text-muted-foreground">{actor.sub}</div>
                </TableCell>
                <TableCell>
                  {r.targetName ? (
                    <>
                      <div>{r.targetName}</div>
                      {r.targetDeleted && <div className="text-xs text-muted-foreground">Deleted account</div>}
                    </>
                  ) : (
                    '—'
                  )}
                </TableCell>
                <TableCell className="min-w-[14rem] text-xs">{securitySummary(r) || '—'}</TableCell>
                <TableCell>{r.result ? <ResultBadge result={r.result} /> : '—'}</TableCell>
                <TableCell className="whitespace-nowrap font-mono text-xs">{r.ip ?? '—'}</TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}
