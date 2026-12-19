import { Link } from 'react-router-dom';
import { RECORD_STATE_LABEL, type ActivityRecord } from '@/lib/developer';

// Phase 36D: the record an activity is about; a link while it still exists.
export default function ActivityRecordLink({ record }: { record: ActivityRecord | null }) {
  if (!record) return <span className="text-muted-foreground">—</span>;
  return (
    <span>
      {record.link ? (
        <Link to={record.link} className="text-primary hover:underline" onClick={(e) => e.stopPropagation()}>
          {record.label}
        </Link>
      ) : (
        record.label
      )}
      {record.state !== 'ACTIVE' && (
        <span className="block text-xs text-muted-foreground">{RECORD_STATE_LABEL[record.state]}</span>
      )}
    </span>
  );
}
